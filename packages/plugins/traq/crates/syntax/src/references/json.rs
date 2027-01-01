use serde::{
    Deserialize, Deserializer,
    de::{MapAccess, SeqAccess, Visitor},
};
use std::{borrow::Cow, fmt};

#[derive(Default)]
pub(super) struct Fields<'a> {
    pub(super) target: Option<Cow<'a, str>>,
    pub(super) id: Option<Cow<'a, str>>,
    pub(super) label: Option<Cow<'a, str>>,
}

impl<'de> Deserialize<'de> for Fields<'de> {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct ReferenceVisitor;

        impl<'de> Visitor<'de> for ReferenceVisitor {
            type Value = Fields<'de>;

            fn expecting(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
                formatter.write_str("a reference object")
            }

            fn visit_map<M: MapAccess<'de>>(self, mut map: M) -> Result<Self::Value, M::Error> {
                let mut fields = Fields::default();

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
