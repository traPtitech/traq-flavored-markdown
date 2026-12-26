use serde::{Deserialize, Deserializer, Serialize, de::Error as _};
use std::{cmp::Ordering, collections::BTreeSet};

/// TFMB IDs follow the code-unit order used by the TypeScript protocol.
pub fn compare_utf16(left: &str, right: &str) -> Ordering {
    if left.is_ascii() || right.is_ascii() {
        return left.cmp(right);
    }

    left.encode_utf16().cmp(right.encode_utf16())
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Layout {
    String,
    Boolean,
    Uint,
    Float,
    Literal(String),
    Variants(Vec<String>),
    Nullable(Box<Self>),
    Array(Box<Self>),
    Object(Vec<(String, Self)>),
    Choice(#[serde(deserialize_with = "deserialize_choice")] Vec<Self>),
}

fn deserialize_choice<'de, D: Deserializer<'de>>(deserializer: D) -> Result<Vec<Layout>, D::Error> {
    let items = Vec::<Layout>::deserialize(deserializer)?;
    Layout::choice_discriminator(&items).map_err(D::Error::custom)?;
    Ok(items)
}

impl Layout {
    pub fn choice_tag(&self) -> Option<(&str, &str)> {
        let Self::Object(fields) = self else {
            return None;
        };

        let mut tags = fields.iter().filter_map(|(name, field)| match field {
            Self::Literal(value) => Some((name.as_str(), value.as_str())),
            _ => None,
        });

        let tag = tags.next()?;
        tags.next().is_none().then_some(tag)
    }

    pub fn choice_discriminator(items: &[Self]) -> Result<&str, &'static str> {
        let (discriminator, _) = items
            .first()
            .and_then(Self::choice_tag)
            .ok_or("expected a tagged choice object")?;
        let mut tags = BTreeSet::new();

        for item in items {
            let Self::Object(fields) = item else {
                return Err("expected a choice object");
            };

            let mut names = BTreeSet::new();
            if fields
                .iter()
                .any(|(name, _)| name.is_empty() || !names.insert(name))
            {
                return Err("invalid choice field");
            }

            let (name, value) = item
                .choice_tag()
                .ok_or("expected one literal per choice object")?;

            if name != discriminator || value.is_empty() || !tags.insert(value) {
                return Err("inconsistent or duplicate choice tag");
            }
        }

        Ok(discriminator)
    }

    pub fn is_empty_object(&self) -> bool {
        matches!(self, Self::Object(fields) if fields.is_empty())
    }
}
