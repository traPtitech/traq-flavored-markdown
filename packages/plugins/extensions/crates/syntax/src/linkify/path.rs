use markdown_parser::ParseError;

// A failed probe can extend past the path. Even a successful one must be
// scanned again to balance parentheses inside the quoted segment.
fn closing_quote(
    tail: &str,
    quote: char,
    spend: &mut impl FnMut(usize) -> Result<(), ParseError>,
) -> Result<Option<usize>, ParseError> {
    for (offset, ch) in tail.char_indices() {
        spend(ch.len_utf8())?;

        if ch == quote {
            return Ok((offset > 0).then_some(offset));
        }

        if ch.is_whitespace() || ch.is_control() {
            break;
        }
    }

    Ok(None)
}

pub(super) fn path_end(
    text: &str,
    start: usize,
    mut spend: impl FnMut(usize) -> Result<(), ParseError>,
) -> Result<usize, ParseError> {
    if !text[start..].starts_with(['/', '?', '#']) {
        return Ok(start);
    }

    let mut end = start;
    let mut pairs = vec![];
    let mut quoted_until = 0;

    for (offset, ch) in text[start..].char_indices() {
        spend(ch.len_utf8())?;
        let position = start + offset;

        // Count only brackets inside this URL, not an enclosing prose opener.
        // Match parentheses even in quoted path segments. An unmatched closing
        // parenthesis ends the URL immediately, before any following prose.
        if ch == '(' {
            pairs.push((')', position));
        } else if ch == ')' {
            if pairs.last().is_none_or(|(close, _)| *close != ')') {
                break;
            }

            pairs.pop();
        }

        if position < quoted_until {
            end = position + ch.len_utf8();
            continue;
        }

        if ch.is_whitespace() || ch.is_control() || "<>｜".contains(ch) {
            // Leave an unescaped hard break for the inline parser.
            if matches!(ch, '\n' | '\r') {
                let slashes = text[start..position]
                    .bytes()
                    .rev()
                    .take_while(|&byte| byte == b'\\')
                    .count();

                spend(slashes)?;
                end -= slashes % 2;
            }

            break;
        }

        if ch == '"' || ch == '\'' {
            let tail = &text[position + 1..];

            if let Some(close) = closing_quote(tail, ch, &mut spend)? {
                quoted_until = position + close + 2;
            } else if ch == '"'
                || !tail
                    .chars()
                    .next()
                    .is_some_and(|c| c.is_alphanumeric() || c == '-')
            {
                break;
            }
        }

        if let Some(close) = match ch {
            '[' => Some(']'),
            '{' => Some('}'),
            _ => None,
        } {
            pairs.push((close, position));
        } else if "]}".contains(ch) {
            if pairs.last().is_none_or(|(close, _)| *close != ch) {
                break;
            }

            pairs.pop();
        }

        end = position + ch.len_utf8();
    }

    if let Some((_, open)) = pairs.first() {
        end = *open;
    }

    // Keep terminal underscores and hyphens, which commonly belong to URL
    // identifiers. Other prose/formatting punctuation follows GFM trimming;
    // interior tildes remain URL text. Explicit links bypass this scan.
    while let Some(last) = text[start..end].chars().next_back() {
        spend(last.len_utf8())?;

        if last == ';' {
            // Inspect only the final alphanumeric run, so a long run of
            // semicolons cannot repeatedly scan the entire path.
            let suffix = &text[start..end - 1];
            let boundary = suffix.rfind(|ch: char| !ch.is_ascii_alphanumeric());
            spend(suffix.len() - boundary.unwrap_or(0))?;

            if let Some(index) = boundary
                && suffix.as_bytes()[index] == b'&'
                && index + 1 < suffix.len()
            {
                end = start + index;
                continue;
            }
        }

        if "?!.,:*~;".contains(last) {
            end -= last.len_utf8();
        } else {
            break;
        }
    }

    if end == start + 1 && !text[start..].starts_with('/') {
        Ok(start)
    } else {
        Ok(end)
    }
}

#[cfg(test)]
mod tests {
    fn path_end(path: &str) -> usize {
        super::path_end(path, 0, |_| Ok(())).unwrap()
    }

    #[test]
    fn path_work_includes_discarded_bytes_and_quote_probes() {
        for path in ["/a(未完", "/a\"未完", "/a&amp;"] {
            let mut work = 0;

            let end = super::path_end(path, 0, |bytes| {
                work += bytes;
                Ok(())
            })
            .unwrap();

            assert_eq!(&path[..end], "/a");
            assert!(work >= path.len(), "{path}: {work}");
        }
    }

    #[test]
    fn distinguishes_hard_breaks_from_path_backslashes() {
        for newline in ["\n", "\r\n", "\r"] {
            for count in 0..=4 {
                let path = format!("/a{}{newline}b", "\\".repeat(count));

                assert_eq!(path_end(&path), 2 + count - count % 2);
            }
        }

        for path in ["/a\\b", "/a\\"] {
            assert_eq!(path_end(path), path.len());
        }
    }
}
