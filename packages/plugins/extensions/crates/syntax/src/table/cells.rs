use super::Alignment;
use std::ops::Range;

pub(super) fn columns(raw: &str) -> impl Iterator<Item = Range<usize>> + '_ {
    let row = raw.trim_start();
    let start = raw.len() - row.len();
    let end = start + row.trim_end().len();
    let first = start + usize::from(row.starts_with('|'));

    let mut separators = raw[first..end]
        .match_indices('|')
        .map(move |(index, _)| first + index)
        .filter(|&index| !escaped_pipe(raw, index));

    let mut begin = first;

    std::iter::from_fn(move || {
        if begin >= end {
            return None;
        }

        let separator = separators.next().unwrap_or(end);
        let column = begin..separator;
        begin = separator + 1;

        Some(column)
    })
}

fn escaped_pipe(raw: &str, pos: usize) -> bool {
    let mut backslashes = 0;

    while pos > backslashes && raw.as_bytes()[pos - backslashes - 1] == b'\\' {
        backslashes += 1;
    }

    backslashes % 2 != 0
}

pub(super) fn can_start(header: &str) -> bool {
    !header.starts_with("    ") && header.contains('|')
}

pub(super) fn scan_header(
    header: &str,
    delimiter: &str,
    mut emit: impl FnMut(Option<Alignment>),
) -> bool {
    if delimiter.starts_with("    ") {
        return false;
    }

    let line = delimiter.trim();
    if line.len() < 2 || line.starts_with("- ") {
        return false;
    }

    let mut headings = columns(header);
    let mut separators = columns(delimiter).peekable();
    if separators.peek().is_none() {
        return false;
    }

    for column in separators {
        if headings.next().is_none() {
            return false;
        }

        let Some(alignment) = alignment_cell(delimiter, column) else {
            return false;
        };

        emit(alignment);
    }

    headings.next().is_none()
}

fn alignment_cell(delimiter: &str, range: Range<usize>) -> Option<Option<Alignment>> {
    let cell = delimiter[range].trim();
    let dashes = cell.trim_start_matches(':').trim_end_matches(':');

    if dashes.is_empty()
        || !dashes.bytes().all(|b| b == b'-')
        || cell.starts_with("::")
        || cell.ends_with("::")
    {
        return None;
    }

    Some(match (cell.starts_with(':'), cell.ends_with(':')) {
        (true, true) => Some(Alignment::Center),
        (true, false) => Some(Alignment::Left),
        (false, true) => Some(Alignment::Right),
        _ => None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn columns_keep_internal_empty_cells_and_escaped_edges() {
        for (source, expected) in [
            ("  ", vec![]),
            (" | ", vec![]),
            (" || ", vec![""]),
            ("||a||", vec!["", "a", ""]),
            (r"  \|猫|犬\| ", vec![r"\|猫", r"犬\|"]),
            (r"|a\\|b|", vec![r"a\\", "b"]),
        ] {
            let cells: Vec<_> = columns(source).map(|range| &source[range]).collect();
            assert_eq!(cells, expected, "{source:?}");
        }
    }

    #[test]
    fn headers_require_one_valid_separator_per_column() {
        for delimiter in ["|---|", "|---|---|---|", "|---|::---|", "||"] {
            assert!(!scan_header("a|b", delimiter, |_| {}), "{delimiter}");
        }

        let mut alignments = vec![];

        assert!(scan_header("a|b", ":--|--:", |alignment| {
            alignments.push(alignment);
        }));

        assert_eq!(alignments, [Some(Alignment::Left), Some(Alignment::Right)]);
    }
}
