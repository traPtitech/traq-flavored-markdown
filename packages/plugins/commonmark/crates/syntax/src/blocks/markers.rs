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

pub(super) fn underline(line: &str) -> Option<u8> {
    if line.starts_with("    ") || line.starts_with('\t') {
        return None;
    }

    let line = line.trim_matches(ascii_space);
    let marker = *line.as_bytes().first()?;

    (matches!(marker, b'=' | b'-') && line.bytes().all(|b| b == marker))
        .then_some(if marker == b'=' { 1 } else { 2 })
}

pub(super) fn heading(line: &str) -> Option<(u8, usize)> {
    let indent = line.len() - line.trim_start_matches(' ').len();

    if indent > 3 {
        return None;
    }

    let line = &line[indent..];
    let level = line.bytes().take_while(|b| *b == b'#').count();
    let valid_level = (1..=6).contains(&level);
    let has_separator = line.len() == level || line[level..].starts_with([' ', '\t']);

    if !valid_level || !has_separator {
        return None;
    }

    Some((
        level as u8,
        indent + level + line[level..].len() - line[level..].trim_start_matches([' ', '\t']).len(),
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
