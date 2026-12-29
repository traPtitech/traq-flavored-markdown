use super::ReferenceEmbeddingCandidate;
use markdown_ast::Span;
use std::ops::Range;

// Scan the original spelling across formatting nodes, but never extend a URL
// through an explicit link, an image or code into adjacent prose.
pub(super) fn exclude_url_candidates(
    source: &str,
    boundaries: &[Span],
    candidates: &mut Vec<ReferenceEmbeddingCandidate>,
) {
    if candidates.is_empty() {
        return;
    }

    let mut start = 0;
    let mut urls = Vec::new();

    for span in boundaries {
        collect_urls(&source[start..span.start], start, &mut urls);
        start = span.end;
    }

    collect_urls(&source[start..], start, &mut urls);

    let mut urls = urls.into_iter().peekable();

    candidates.retain(|candidate| {
        let position = candidate.span.start;

        while urls.peek().is_some_and(|range| range.end <= position) {
            urls.next();
        }

        urls.peek().is_none_or(|range| !range.contains(&position))
    });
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

// A grammar without linkification leaves bare email addresses in text nodes.
pub(super) fn is_email(before: &str, after: &str) -> bool {
    let Some(last) = before.as_bytes().last() else {
        return false;
    };

    if !last.is_ascii_alphanumeric() && !b".!#$%&'*+/=?^_`{|}~-".contains(last) {
        return false;
    }

    let host = after
        .split(|c: char| !c.is_ascii_alphanumeric() && !matches!(c, '.' | '-'))
        .next()
        .unwrap_or_default()
        .trim_end_matches('.');

    host.contains('.') && host.split('.').all(|label| !label.is_empty())
}
