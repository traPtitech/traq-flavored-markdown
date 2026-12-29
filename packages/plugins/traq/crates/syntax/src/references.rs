use serde::{
    Deserialize, Deserializer,
    de::{MapAccess, SeqAccess, Visitor},
};
use std::{borrow::Cow, fmt};

use markdown_parser::ParseError;
use markdown_parser::grammar::SyntaxPlugin;
use markdown_parser::grammar::{Inline, RuleId};
use markdown_parser::rules::Budget;
use markdown_parser::rules::inline::InlineInput;
use markdown_parser::rules::inline::InlineMatch;
use markdown_parser::rules::inline::InlineRule;
use markdown_parser::source::ViewOffset;

pub use markdown_traq_contracts::{Embedding, EmbeddingKind, Reference, ReferenceKind};

pub(super) const JSON_REFERENCE: RuleId<Inline> = RuleId::new("traq/references", "json_reference");

pub fn inline_rule() -> &'static InlineRule {
    static RULE: std::sync::LazyLock<InlineRule> =
        std::sync::LazyLock::new(|| InlineRule::new(b"!", parse).identified_by(JSON_REFERENCE));

    &RULE
}

pub fn plugin() -> &'static SyntaxPlugin {
    static PLUGIN: std::sync::LazyLock<SyntaxPlugin> = std::sync::LazyLock::new(|| {
        let mut plugin = SyntaxPlugin::new(&markdown_traq_contracts::declarations().references);
        plugin.add(inline_rule());
        plugin
    });

    &PLUGIN
}

fn parse(input: &InlineInput<'_>, budget: &mut Budget) -> Result<Option<InlineMatch>, ParseError> {
    parse_at(input, input.position, budget)
}

pub(super) fn parse_at(
    input: &InlineInput<'_>,
    position: ViewOffset,
    budget: &mut Budget,
) -> Result<Option<InlineMatch>, ParseError> {
    if !input.source.text()[position.get()..].starts_with("!{") {
        return Ok(None);
    }

    let Some(end) = json_end(input, position, budget)? else {
        return Ok(None);
    };

    budget.spend(end - position)?;

    let text = &input.source[position + 1..end];

    let Some(data) = reference_data(text) else {
        return Ok(None);
    };

    Ok(Some(InlineMatch::leaf(end, data)))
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

#[derive(Default)]
struct RawRef<'a> {
    target: Option<Cow<'a, str>>,
    id: Option<Cow<'a, str>>,
    label: Option<Cow<'a, str>>,
}

impl<'de> Deserialize<'de> for RawRef<'de> {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct ReferenceVisitor;

        impl<'de> Visitor<'de> for ReferenceVisitor {
            type Value = RawRef<'de>;

            fn expecting(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
                formatter.write_str("a reference object")
            }

            fn visit_map<M: MapAccess<'de>>(self, mut map: M) -> Result<Self::Value, M::Error> {
                let mut fields = RawRef::default();

                while let Some(field) = map.next_key()? {
                    let slot = match field {
                        ReferenceField::Type => &mut fields.target,
                        ReferenceField::Id => &mut fields.id,
                        ReferenceField::Raw => &mut fields.label,
                        ReferenceField::Other => {
                            map.next_value::<DiscardJson>()?;
                            continue;
                        }
                    };

                    *slot = map.next_value::<OptionalText<'_>>()?.0;
                }

                Ok(fields)
            }
        }

        deserializer.deserialize_map(ReferenceVisitor)
    }
}

enum ReferenceField {
    Type,
    Id,
    Raw,
    Other,
}

impl<'de> Deserialize<'de> for ReferenceField {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct FieldVisitor;

        impl Visitor<'_> for FieldVisitor {
            type Value = ReferenceField;

            fn expecting(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
                formatter.write_str("a reference field name")
            }

            fn visit_str<E>(self, value: &str) -> Result<Self::Value, E> {
                Ok(match value {
                    "type" => ReferenceField::Type,
                    "id" => ReferenceField::Id,
                    "raw" => ReferenceField::Raw,
                    _ => ReferenceField::Other,
                })
            }
        }

        deserializer.deserialize_identifier(FieldVisitor)
    }
}

struct OptionalText<'a>(Option<Cow<'a, str>>);

impl<'de> Deserialize<'de> for OptionalText<'de> {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        deserializer.deserialize_any(TextVisitor::<true>).map(Self)
    }
}

struct DiscardJson;

impl<'de> Deserialize<'de> for DiscardJson {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        // Visit discarded strings so their escape sequences receive the same validation.
        deserializer
            .deserialize_any(TextVisitor::<false>)
            .map(|_| Self)
    }
}

struct TextVisitor<const KEEP_TEXT: bool>;

impl<'de, const KEEP_TEXT: bool> Visitor<'de> for TextVisitor<KEEP_TEXT> {
    type Value = Option<Cow<'de, str>>;

    fn expecting(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str("a JSON value")
    }

    fn visit_borrowed_str<E>(self, value: &'de str) -> Result<Self::Value, E> {
        Ok(KEEP_TEXT.then_some(Cow::Borrowed(value)))
    }

    fn visit_str<E>(self, value: &str) -> Result<Self::Value, E> {
        Ok(KEEP_TEXT.then(|| Cow::Owned(value.into())))
    }

    fn visit_unit<E>(self) -> Result<Self::Value, E> {
        Ok(None)
    }

    fn visit_bool<E>(self, _: bool) -> Result<Self::Value, E> {
        Ok(None)
    }

    fn visit_i64<E>(self, _: i64) -> Result<Self::Value, E> {
        Ok(None)
    }

    fn visit_u64<E>(self, _: u64) -> Result<Self::Value, E> {
        Ok(None)
    }

    fn visit_f64<E>(self, _: f64) -> Result<Self::Value, E> {
        Ok(None)
    }

    fn visit_seq<S: SeqAccess<'de>>(self, mut sequence: S) -> Result<Self::Value, S::Error> {
        while sequence.next_element::<DiscardJson>()?.is_some() {}

        Ok(None)
    }

    fn visit_map<M: MapAccess<'de>>(self, mut map: M) -> Result<Self::Value, M::Error> {
        while map.next_entry::<DiscardJson, DiscardJson>()?.is_some() {}

        Ok(None)
    }
}

fn reference_data(text: &str) -> Option<markdown_parser::AnyPayload> {
    let RawRef { target, id, label } = serde_json::from_str(text).ok()?;
    let target = target?;
    let id = id?.into_owned().into();

    if let Some(kind) = embedding_kind(&target) {
        return Some(markdown_parser::AnyPayload::new(Embedding {
            kind,
            id,
            label: label.unwrap_or_default().into_owned(),
            literal: format!("!{text}"),
        }));
    }

    Some(markdown_parser::AnyPayload::new(Reference {
        kind: reference_kind(&target)?,
        id,
        label: label?.into_owned(),
    }))
}

fn embedding_kind(target: &str) -> Option<EmbeddingKind> {
    match target {
        "file" => Some(EmbeddingKind::File),
        "message" => Some(EmbeddingKind::Message),
        _ => None,
    }
}

fn reference_kind(target: &str) -> Option<ReferenceKind> {
    match target {
        "user" => Some(ReferenceKind::User),
        "group" => Some(ReferenceKind::Group),
        "channel" => Some(ReferenceKind::Channel),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reference_fields_preserve_legacy_json_value_semantics() {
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
