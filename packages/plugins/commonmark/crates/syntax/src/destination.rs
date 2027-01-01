use crate::inlines::entities::unescape;
use markdown_commonmark_contracts::{LinkDestination, LinkDestinationKind};
use markdown_parser::ParseError;
use markdown_parser::source::{Cursor, ViewOffset};
use markdown_syntax::url;

#[derive(Clone)]
pub(crate) struct Destination {
    pub target: LinkDestination,
    pub title: Option<String>,
}

impl Destination {
    pub fn new(raw_target: &str, title: Option<String>) -> Self {
        let value = unescape(raw_target);
        let trimmed = value.trim();

        let kind = if trimmed.starts_with("//") {
            LinkDestinationKind::SchemeRelative
        } else if url::scheme(trimmed).is_some() {
            LinkDestinationKind::Absolute
        } else {
            LinkDestinationKind::Relative
        };

        Self {
            target: LinkDestination {
                kind,
                url: url::encode(&value),
            },
            title,
        }
    }
}

pub(crate) fn inline(
    mut cursor: Cursor<'_, '_>,
) -> Result<Option<(ViewOffset, Destination)>, ParseError> {
    if cursor.peek() != Some('(') {
        return Ok(None);
    }

    cursor.advance(1)?;
    skip_spaces(&mut cursor)?;

    let Some(target) = target(&mut cursor)? else {
        return Ok(None);
    };

    let title = if skip_spaces(&mut cursor)? && starts_title(&cursor) {
        let Some(title) = title(&mut cursor)? else {
            return Ok(None);
        };

        skip_spaces(&mut cursor)?;
        Some(title)
    } else {
        None
    };

    if cursor.peek() != Some(')') {
        return Ok(None);
    }

    cursor.advance(1)?;
    let destination = Destination::new(target, title.map(|value| unescape(value).into_owned()));

    Ok(Some((cursor.position(), destination)))
}

pub(crate) fn skip_spaces(cursor: &mut Cursor<'_, '_>) -> Result<bool, ParseError> {
    let before = cursor.position();
    cursor.skip_while(|ch| matches!(ch, ' ' | '\t' | '\n'))?;
    Ok(cursor.position() != before)
}

fn escaped_punctuation(cursor: &Cursor<'_, '_>) -> bool {
    cursor
        .tail()
        .as_bytes()
        .get(1)
        .is_some_and(u8::is_ascii_punctuation)
}

/// Borrow the original spelling until the surrounding syntax is accepted.
pub(crate) fn target<'a>(cursor: &mut Cursor<'a, '_>) -> Result<Option<&'a str>, ParseError> {
    let angle = cursor.peek() == Some('<');

    if angle {
        cursor.advance(1)?;
    }

    let start = cursor.position();
    let mut depth = 0;

    while let Some(ch) = cursor.peek() {
        if ch == '\\' && escaped_punctuation(cursor) {
            cursor.advance(2)?;
            continue;
        }

        if angle {
            if ch == '>' {
                break;
            }

            if ch == '<' || ch == '\n' {
                return Ok(None);
            }
        } else {
            if ch <= ' ' || ch == ')' && depth == 0 {
                break;
            }

            if ch == '(' {
                depth += 1;
                cursor.nesting(depth)?;
            } else if ch == ')' {
                depth -= 1;
            }
        }

        cursor.advance(ch.len_utf8())?;
    }

    if depth != 0 || angle && cursor.peek() != Some('>') {
        return Ok(None);
    }

    let value = cursor.consumed_since(start)?;

    if angle {
        cursor.advance(1)?;
    }

    Ok(Some(value))
}

pub(crate) fn starts_title(cursor: &Cursor<'_, '_>) -> bool {
    matches!(cursor.peek(), Some('"' | '\'' | '('))
}

pub(crate) fn title<'a>(cursor: &mut Cursor<'a, '_>) -> Result<Option<&'a str>, ParseError> {
    let Some(opening) = cursor.next_char()? else {
        return Ok(None);
    };

    let closing = if opening == '(' { ')' } else { opening };
    let start = cursor.position();

    while let Some(ch) = cursor.peek() {
        if ch == closing {
            let value = cursor.consumed_since(start)?;
            cursor.advance(1)?;
            return Ok(Some(value));
        }

        if ch == '\\' && escaped_punctuation(cursor) {
            cursor.advance(2)?;
        } else {
            cursor.advance(ch.len_utf8())?;
        }
    }

    Ok(None)
}
