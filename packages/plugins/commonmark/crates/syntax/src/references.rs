use crate::destination::{self, Destination};
use crate::inlines::entities::unescape;
use markdown_parser::ParseError;
use markdown_parser::rules::Budget;
use markdown_parser::source::{Cursor, ViewOffset};
use std::collections::HashMap;

#[derive(Default)]
pub(crate) struct ReferenceMap(HashMap<String, Destination>);

impl ReferenceMap {
    pub fn get(&self, label: &str, budget: &mut Budget) -> Result<Option<Destination>, ParseError> {
        // Nested shortcut references may repeatedly normalize overlapping labels.
        budget.spend(label.len())?;

        let Some(destination) = self.0.get(&key(label)) else {
            return Ok(None);
        };

        budget.reserve_payload(
            destination
                .target
                .url
                .len()
                .saturating_add(destination.title.as_ref().map_or(0, String::len)),
        )?;

        Ok(Some(destination.clone()))
    }

    pub fn insert(&mut self, label: String, destination: Destination) {
        self.0.entry(label).or_insert(destination);
    }
}

fn key(value: &str) -> String {
    let mut result = String::with_capacity(value.len());

    for word in value.split_whitespace() {
        if !result.is_empty() {
            result.push(' ');
        }

        result.push_str(word);
    }

    if result.is_ascii() {
        result.make_ascii_uppercase();
        result
    } else {
        result.to_lowercase().to_uppercase()
    }
}

pub(crate) fn label<'a>(cursor: &mut Cursor<'a, '_>) -> Result<Option<&'a str>, ParseError> {
    if cursor.peek() != Some('[') {
        return Ok(None);
    }

    cursor.advance(1)?;
    let start = cursor.position();

    while let Some(ch) = cursor.peek() {
        match ch {
            '\\' => {
                cursor.advance(1)?;
                cursor.next_char()?;
            }

            '[' => return Ok(None),

            ']' => {
                let label = cursor.consumed_since(start)?;
                cursor.advance(1)?;
                return Ok(Some(label));
            }

            _ => cursor.advance(ch.len_utf8())?,
        }
    }

    Ok(None)
}

pub(crate) struct Definition<'a> {
    pub end: ViewOffset,
    label: &'a str,
    target: &'a str,
    title: Option<&'a str>,
}

impl Definition<'_> {
    pub fn resolve(self) -> (String, Destination) {
        let title = self.title.map(|title| {
            let decoded = unescape(title);

            if !decoded.contains('\n') && !decoded.starts_with([' ', '\t']) {
                return decoded.into_owned();
            }

            let mut title = String::with_capacity(decoded.len());

            for line in decoded.split_inclusive('\n') {
                title.push_str(line.trim_start_matches([' ', '\t']));
            }

            title
        });

        (key(self.label), Destination::new(self.target, title))
    }
}

pub(crate) fn definition<'a>(
    source: &'a str,
    budget: &mut Budget,
) -> Result<Option<Definition<'a>>, ParseError> {
    let mut cursor = Cursor::from_byte_index(source, 0, budget)?;
    cursor.skip_while(|ch| matches!(ch, ' ' | '\t'))?;

    let Some(label) = label(&mut cursor)? else {
        return Ok(None);
    };

    if cursor.peek() != Some(':') || label.trim().is_empty() {
        return Ok(None);
    }

    cursor.advance(1)?;
    destination::skip_spaces(&mut cursor)?;

    if cursor.tail().is_empty() {
        return Ok(None);
    }

    let Some(target) = destination::target(&mut cursor)? else {
        return Ok(None);
    };

    let target_end = cursor.position();
    let plain_end = line_end(&mut cursor)?;
    destination::skip_spaces(&mut cursor)?;

    if cursor.position() != target_end
        && destination::starts_title(&cursor)
        && let Some(title) = destination::title(&mut cursor)?
        && let Some(end) = line_end(&mut cursor)?
    {
        return Ok(Some(Definition {
            end,
            label,
            target,
            title: Some(title),
        }));
    }

    // A malformed title can leave a complete definition on the preceding line.
    Ok(plain_end.map(|end| Definition {
        end,
        label,
        target,
        title: None,
    }))
}

fn line_end(cursor: &mut Cursor<'_, '_>) -> Result<Option<ViewOffset>, ParseError> {
    cursor.skip_while(|ch| matches!(ch, ' ' | '\t'))?;

    Ok(match cursor.peek() {
        Some('\n') => Some(cursor.position() + 1),
        None => Some(cursor.position()),
        Some(_) => None,
    })
}
