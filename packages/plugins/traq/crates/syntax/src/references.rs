mod json;

use markdown_parser::grammar::SyntaxPlugin;
use markdown_parser::rules::Budget;
use markdown_parser::rules::inline::{InlineInput, InlineMatch, InlineRule};
use markdown_parser::source::ViewOffset;
use markdown_parser::{AnyPayload, ParseError};
use std::borrow::Cow;
use std::sync::LazyLock;

pub use markdown_traq_contracts::{Embedding, EmbeddingKind, Reference, ReferenceKind};

pub fn plugin() -> &'static SyntaxPlugin {
    static PLUGIN: LazyLock<SyntaxPlugin> = LazyLock::new(|| {
        let rule = InlineRule::new(b"!", parse).identified_by(crate::rules::JSON_REFERENCE);

        SyntaxPlugin::from_rule(&markdown_traq_contracts::declarations().references, rule)
    });

    &PLUGIN
}

fn parse(input: &InlineInput<'_>, budget: &mut Budget) -> Result<Option<InlineMatch>, ParseError> {
    let Some((end, candidate)) = recognize(input, input.position, budget)? else {
        return Ok(None);
    };

    let data = candidate.into_payload(&input.source[input.position..end]);
    Ok(Some(InlineMatch::leaf(end, data)))
}

pub(super) fn starts_at(
    input: &InlineInput<'_>,
    position: ViewOffset,
    budget: &mut Budget,
) -> Result<bool, ParseError> {
    Ok(recognize(input, position, budget)?.is_some())
}

fn recognize<'a>(
    input: &'a InlineInput<'_>,
    position: ViewOffset,
    budget: &mut Budget,
) -> Result<Option<(ViewOffset, Candidate<'a>)>, ParseError> {
    if !input.source.text()[position.get()..].starts_with("!{") {
        return Ok(None);
    }

    let Some(end) = json_end(input, position, budget)? else {
        return Ok(None);
    };

    budget.spend(end - position)?;

    let text = &input.source[position + 1..end];

    Ok(Candidate::decode(text).map(|candidate| (end, candidate)))
}

fn json_end(
    input: &InlineInput<'_>,
    position: ViewOffset,
    budget: &mut Budget,
) -> Result<Option<ViewOffset>, ParseError> {
    let bytes = input.source.text().as_bytes();

    let mut stack = vec![];
    let mut quote = false;
    let mut escaped = false;

    for (index, &byte) in bytes.iter().enumerate().skip((position + 1).get()) {
        budget.spend(1)?;

        if quote {
            if escaped {
                escaped = false;
            } else if byte == b'\\' {
                escaped = true;
            } else if byte == b'"' {
                quote = false;
            }

            continue;
        }

        match byte {
            b'"' => quote = true,

            b'{' | b'[' => {
                stack.push(byte);
                budget.nesting(stack.len())?;
            }

            b'}' | b']' => {
                if stack.pop() != Some(if byte == b'}' { b'{' } else { b'[' }) {
                    return Ok(None);
                }

                if stack.is_empty() {
                    return Ok(Some(input.source.offset(index + 1)?));
                }
            }

            _ => {}
        }
    }

    Ok(None)
}

enum Target<'a> {
    Reference(ReferenceKind, Cow<'a, str>),
    Embedding(EmbeddingKind, Cow<'a, str>),
}

struct Candidate<'a> {
    id: Cow<'a, str>,
    target: Target<'a>,
}

impl<'a> Candidate<'a> {
    fn decode(text: &'a str) -> Option<Self> {
        let json::Fields { target, id, label } = serde_json::from_str(text).ok()?;
        let id = id?;

        let target = match target?.as_ref() {
            "file" => Target::Embedding(EmbeddingKind::File, label.unwrap_or_default()),
            "message" => Target::Embedding(EmbeddingKind::Message, label.unwrap_or_default()),
            "user" => Target::Reference(ReferenceKind::User, label?),
            "group" => Target::Reference(ReferenceKind::Group, label?),
            "channel" => Target::Reference(ReferenceKind::Channel, label?),
            _ => return None,
        };

        Some(Self { id, target })
    }

    fn into_payload(self, literal: &str) -> AnyPayload {
        let id = self.id.into_owned().into();

        match self.target {
            Target::Reference(kind, label) => AnyPayload::new(Reference {
                kind,
                id,
                label: label.into_owned(),
            }),
            Target::Embedding(kind, label) => AnyPayload::new(Embedding {
                kind,
                id,
                label: label.into_owned(),
                literal: literal.into(),
            }),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn reference_data(text: &str) -> Option<AnyPayload> {
        Some(Candidate::decode(text)?.into_payload(&format!("!{text}")))
    }

    #[test]
    fn reference_fields_validate_escapes_and_keep_the_last_value() {
        let parsed = reference_data(
            r#"{"type":"ignored","t\u0079pe":"user","id":"id","raw":"\u732b","extra":[1e500,{"extr\u0061":"\u0076alid"}]}"#,
        )
        .unwrap();

        let reference = parsed.downcast_ref::<Reference>().unwrap();
        assert_eq!(reference.kind, ReferenceKind::User);
        assert_eq!(reference.label, "\u{732b}");

        let parsed = reference_data(r#"{"type":"file","id":"id","raw":23}"#).unwrap();
        assert!(parsed.downcast_ref::<Embedding>().unwrap().label.is_empty());

        assert!(reference_data(r#"{"type":"user","id":"id","raw":23}"#).is_none());
        assert!(
            reference_data(r#"{"type":"user","id":"id","raw":"name","extra":["\uD800"]}"#)
                .is_none()
        );
    }
}
