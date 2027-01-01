use markdown_commonmark_contracts::HeadingLevel;
use markdown_parser::ParseError;
use markdown_parser::rules::Budget;
use markdown_parser::rules::block::{BlockInput, LineIndex};

pub(super) fn blank(line: &str) -> bool {
    line.bytes().all(|b| b == b' ' || b == b'\t')
}

/// Charge lookahead even when its caller leaves the blank lines unconsumed.
pub(super) fn next_nonblank(
    input: &BlockInput<'_>,
    mut index: LineIndex,
    budget: &mut Budget,
) -> Result<Option<LineIndex>, ParseError> {
    while index < input.lines.end() {
        if !blank(input.lookahead(index, budget)?) {
            return Ok(Some(index));
        }

        index += 1;
    }

    Ok(None)
}

pub(super) fn ascii_space(ch: char) -> bool {
    matches!(ch, ' ' | '\t' | '\n' | '\r')
}

pub(super) fn underline(line: &str) -> Option<HeadingLevel> {
    if line.starts_with("    ") || line.starts_with('\t') {
        return None;
    }

    let line = line.trim_matches(ascii_space);
    let marker = *line.as_bytes().first()?;

    let level = match marker {
        b'=' => 1,
        b'-' => 2,
        _ => return None,
    };

    if !line.bytes().all(|b| b == marker) {
        return None;
    }

    HeadingLevel::try_from(level).ok()
}

pub(super) fn heading(line: &str) -> Option<(HeadingLevel, usize)> {
    let indent = line.len() - line.trim_start_matches(' ').len();

    if indent > 3 {
        return None;
    }

    let line = &line[indent..];
    if !line.starts_with('#') {
        return None;
    }

    let width = line.bytes().take_while(|b| *b == b'#').count();
    let level = HeadingLevel::try_from(u8::try_from(width).ok()?).ok()?;
    let rest = &line[width..];

    if !rest.is_empty() && !rest.starts_with([' ', '\t']) {
        return None;
    }

    Some((
        level,
        indent + line.len() - rest.trim_start_matches([' ', '\t']).len(),
    ))
}

pub(super) fn thematic(line: &str) -> bool {
    let mut chars = line.bytes().filter(|b| !b.is_ascii_whitespace());

    let Some(marker) = chars.next() else {
        return false;
    };

    b"-*_".contains(&marker)
        && chars.next() == Some(marker)
        && chars.next() == Some(marker)
        && chars.all(|b| b == marker)
}

pub(super) fn quote(line: &str) -> Option<usize> {
    let indent = line.len() - line.trim_start_matches(' ').len();

    if indent > 3 {
        return None;
    }

    line[indent..]
        .strip_prefix('>')
        .map(|rest| indent + 1 + usize::from(rest.starts_with(' ')))
}
