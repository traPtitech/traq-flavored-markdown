use serde::{Deserialize, Deserializer, Serialize, de::Error as _};
use std::{cmp::Ordering, collections::HashMap};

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
    Variants(LayoutEntries<String>),
    Nullable(Box<Self>),
    Array(Box<Self>),
    Object(LayoutEntries<(String, Self)>),
    Choice(LayoutEntries<Self>),
}

/// Wire IDs follow declaration order. Only the ordered entries cross the wire.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(transparent)]
pub struct LayoutEntries<T> {
    entries: Vec<T>,
    #[serde(skip)]
    indices: HashMap<String, usize>,
}

impl<T> LayoutEntries<T> {
    fn build(
        entries: Vec<T>,
        name: impl Fn(&T) -> Result<&str, &'static str>,
    ) -> Result<Self, &'static str> {
        let mut indices = HashMap::with_capacity(entries.len());

        for (index, entry) in entries.iter().enumerate() {
            if indices.insert(name(entry)?.to_owned(), index).is_some() {
                return Err("duplicate layout entry");
            }
        }

        Ok(Self { entries, indices })
    }

    pub fn as_slice(&self) -> &[T] {
        &self.entries
    }

    pub fn index_of(&self, name: &str) -> Option<usize> {
        self.indices.get(name).copied()
    }
}

impl<'de, T: Deserialize<'de>> Deserialize<'de> for LayoutEntries<T>
where
    Self: TryFrom<Vec<T>, Error = &'static str>,
{
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        Self::try_from(Vec::deserialize(deserializer)?).map_err(D::Error::custom)
    }
}

impl TryFrom<Vec<String>> for LayoutEntries<String> {
    type Error = &'static str;

    fn try_from(entries: Vec<String>) -> Result<Self, Self::Error> {
        if entries.is_empty() {
            return Err("expected at least one variant");
        }

        Self::build(entries, |name| Ok(name))
    }
}

impl TryFrom<Vec<(String, Layout)>> for LayoutEntries<(String, Layout)> {
    type Error = &'static str;

    fn try_from(entries: Vec<(String, Layout)>) -> Result<Self, Self::Error> {
        Self::build(entries, |(name, _)| {
            if name.is_empty() {
                return Err("empty binary field name");
            }

            Ok(name)
        })
    }
}

impl TryFrom<Vec<Layout>> for LayoutEntries<Layout> {
    type Error = &'static str;

    fn try_from(entries: Vec<Layout>) -> Result<Self, Self::Error> {
        let (discriminator, _) = entries
            .first()
            .and_then(Layout::choice_tag)
            .ok_or("expected a tagged choice object")?;
        let discriminator = discriminator.to_owned();

        Self::build(entries, |item| {
            let (name, value) = item
                .choice_tag()
                .ok_or("expected one literal per choice object")?;
            if name != discriminator || value.is_empty() {
                return Err("inconsistent or empty choice tag");
            }

            Ok(value)
        })
    }
}

impl Layout {
    pub fn choice_tag(&self) -> Option<(&str, &str)> {
        let Self::Object(fields) = self else {
            return None;
        };

        let mut tags = fields
            .as_slice()
            .iter()
            .filter_map(|(name, field)| match field {
                Self::Literal(value) => Some((name.as_str(), value.as_str())),
                _ => None,
            });

        let tag = tags.next()?;
        tags.next().is_none().then_some(tag)
    }

    pub fn is_empty_object(&self) -> bool {
        matches!(self, Self::Object(fields) if fields.as_slice().is_empty())
    }
}
