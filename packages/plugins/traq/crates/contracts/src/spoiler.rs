use serde::{Deserialize, Serialize};

#[markdown_definitions::node(role = Inline, children = Inline)]
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "contracts", derive(schemars::JsonSchema))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Spoiler {}

/// Omitting the delimiter preserves a grammar's existing selection.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct SpoilerOptions {
    pub delimiter: Option<SpoilerDelimiter>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SpoilerDelimiter {
    Bang,
}

impl SpoilerDelimiter {
    pub const ALL: [Self; 1] = [Self::Bang];

    pub const fn variant(self) -> &'static str {
        match self {
            Self::Bang => "bang",
        }
    }

    pub const fn marker(self) -> &'static str {
        match self {
            Self::Bang => "!!",
        }
    }
}
