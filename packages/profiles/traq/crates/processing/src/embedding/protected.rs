use markdown_ast::Span;
use std::ops::Range;

// Formatting can split a single address across several inline nodes.
pub(super) fn ranges(source: &str, boundaries: &[Span], visible: &[Span]) -> Vec<Range<usize>> {
    let mut ranges = Vec::new();
    let mut start = 0;

    for boundary in boundaries {
        let segment = &source[start..boundary.start];
        collect_urls(segment, start, &mut ranges);
        collect_emails(segment, start, visible, &mut ranges);
        start = boundary.end;
    }

    collect_urls(&source[start..], start, &mut ranges);
    collect_emails(&source[start..], start, visible, &mut ranges);
    ranges.sort_unstable_by_key(|range| range.start);

    ranges
}

fn collect_urls(source: &str, mut offset: usize, urls: &mut Vec<Range<usize>>) {
    for token in source.split_inclusive(char::is_whitespace) {
        let trimmed_end = token.trim_end_matches(char::is_whitespace);
        let value = trimmed_end
            .trim_start_matches(['(', '[', '{', '<', '>', '\'', '"', '*', '_', '~', '!', '=']);

        if let Some(start) = url_start(value) {
            let base = offset + trimmed_end.len() - value.len();

            let end = value[start..]
                .find(['<', '>'])
                .map_or(value.len(), |end| start + end);

            urls.push(base + start..base + end);
        }

        offset += token.len();
    }
}

fn url_start(value: &str) -> Option<usize> {
    for (position, _) in value.char_indices() {
        if ["http://", "https://", "ftp://"].iter().any(|prefix| {
            value
                .get(position..position + prefix.len())
                .is_some_and(|start| start.eq_ignore_ascii_case(prefix))
        }) && value[..position]
            .chars()
            .next_back()
            .is_none_or(|ch| !ch.is_ascii_alphanumeric() && !"+-".contains(ch))
        {
            return Some(position);
        }
    }

    let value = value.strip_prefix("//").unwrap_or(value);
    let end = value.find(['/', '?', '#'])?;
    let authority = &value[..end];
    let host = authority
        .split_once(':')
        .map_or(authority, |(host, _)| host);

    (host.contains('.')
        && host.split('.').all(|part| {
            !part.is_empty() && part.chars().all(|ch| ch.is_alphanumeric() || ch == '-')
        }))
    .then_some(0)
}

fn collect_emails(source: &str, offset: usize, visible: &[Span], ranges: &mut Vec<Range<usize>>) {
    for (at, _) in source.match_indices('@') {
        let before = &source[..at];
        let local_start = before
            .trim_end_matches(|ch: char| {
                ch.is_ascii_alphanumeric() || ".!#$%&'*+/=?^_`{|}~-".contains(ch)
            })
            .len();

        if local_start == at {
            continue;
        }

        // Formatting delimiters alone (e.g. **@team.dev**) are not a local part.
        let start = offset + local_start;
        let first = visible.partition_point(|span| span.end <= start);
        if visible
            .get(first)
            .is_none_or(|span| span.start >= offset + at)
        {
            continue;
        }

        let domain_start = offset + at + 1;
        if let Some(end) = email_domain_end(&source[at + 1..], domain_start, visible) {
            ranges.push(start..end);
        }
    }
}

fn email_domain_end(source: &str, offset: usize, visible: &[Span]) -> Option<usize> {
    let mut end = offset;
    let mut dots = 0;
    let mut dotted = false;

    for (index, ch) in source.char_indices() {
        let position = offset + index;

        if ch == '.' {
            dots += 1;
        } else if ch.is_ascii_alphanumeric() || ch == '-' {
            if dots > 1 || (dots == 1 && end == offset) {
                return None;
            }

            dotted |= dots == 1;
            dots = 0;
            end = position + 1;
        } else if matches!(ch, '*' | '_' | '~' | '!' | '=') {
            // Skip delimiters consumed by Markdown, preserving literal punctuation.
            let next = visible.partition_point(|span| span.end <= position);

            if visible.get(next).is_none_or(|span| span.start <= position) {
                break;
            }
        } else {
            break;
        }
    }

    dotted.then_some(end)
}
