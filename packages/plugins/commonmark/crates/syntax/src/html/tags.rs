use markdown_parser::{ParseError, rules::Budget};
use regex::Regex;
use std::sync::LazyLock;

// CommonMark 0.31.2 §6.6: a whitespace gap contains at most one line ending.
fn open_close() -> String {
    let ws = r"[ \t]*(?:\n[ \t]*)?";
    let gap = r"(?:[ \t]+(?:\n[ \t]*)?|\n[ \t]*)";
    let name = r"[A-Za-z_:][A-Za-z0-9:._-]*";
    let value = r#"(?:[^ \t\n\r"'=<>`]+|'[^']*'|"[^"]*")"#;
    let attribute = format!(r"{gap}{name}(?:{ws}={ws}{value})?");

    format!(r"(?:<[A-Za-z][A-Za-z0-9-]*(?:{attribute})*{ws}/?>|</[A-Za-z][A-Za-z0-9-]*{ws}>)")
}

pub(super) fn inline_end(source: &str, budget: &mut Budget) -> Result<Option<usize>, ParseError> {
    let delimited = if source.starts_with("<!-->") {
        Some(("<!--", ">"))
    } else if source.starts_with("<!--->") {
        Some(("<!--", "->"))
    } else if source.starts_with("<!--") {
        Some(("<!--", "-->"))
    } else if source.starts_with("<?") {
        Some(("<?", "?>"))
    } else if source.starts_with("<![CDATA[") {
        Some(("<![CDATA[", "]]>"))
    } else if source.starts_with("<!")
        && source
            .as_bytes()
            .get(2)
            .is_some_and(u8::is_ascii_alphabetic)
    {
        Some(("<!", ">"))
    } else {
        None
    };

    if let Some((start, close)) = delimited {
        let end = source[start.len()..]
            .find(close)
            .map(|offset| start.len() + offset + close.len());
        budget.spend(end.unwrap_or(source.len()))?;
        return Ok(end);
    }

    // Only quoted attribute values can contain angle brackets. Bound the
    // candidate before validation so a failed match has a known scan cost.
    let mut quote = None;

    for (index, byte) in source.bytes().enumerate().skip(1) {
        match (quote, byte) {
            (Some(open), _) if open == byte => quote = None,
            (Some(_), _) => {}
            (None, b'"' | b'\'') => quote = Some(byte),
            (None, b'<') => {
                budget.spend(index + 1)?;
                return Ok(None);
            }
            (None, b'>') => {
                let end = index + 1;
                budget.spend(end)?;
                return Ok(complete_tag(&source[..end]).then_some(end));
            }
            _ => {}
        }
    }

    budget.spend(source.len())?;
    Ok(None)
}

pub(super) fn complete_tag(line: &str) -> bool {
    static TAG: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(&format!(r"^{}[ \t]*$", open_close())).expect("valid regular expression")
    });

    TAG.is_match(line)
}
