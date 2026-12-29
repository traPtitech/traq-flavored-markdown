//! Named native presets share their grammar selections with the host SDKs.

use crate::{Grammar, syntax_catalog};
use markdown_parser::{CompiledRules, GrammarBuilder, Parser};
use std::sync::LazyLock;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Preset {
    CommonMark,
    TraqV1,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UnknownPreset(pub String);

impl std::fmt::Display for UnknownPreset {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "unknown grammar preset: {}", self.0)
    }
}

impl std::error::Error for UnknownPreset {}

impl std::str::FromStr for Preset {
    type Err = UnknownPreset;

    fn from_str(name: &str) -> Result<Self, Self::Err> {
        Self::ALL
            .into_iter()
            .find(|profile| profile.name() == name)
            .ok_or_else(|| UnknownPreset(name.to_owned()))
    }
}

pub fn minimal() -> Grammar {
    markdown_commonmark_features::minimal(Preset::TraqV1.order_key())
}

pub fn v1() -> Grammar {
    use crate::plugins::{commonmark, extensions, traq};

    static V1: LazyLock<Grammar> = LazyLock::new(|| {
        markdown_commonmark_features::commonmark()
            .with_order(Preset::TraqV1.order_key())
            .expect("valid traQ order")
            .without(commonmark::html())
            .with(extensions::table())
            .with(extensions::math())
            .with(extensions::strikethrough())
            .with(extensions::mark())
            .with(extensions::linkify())
            .with(traq::spoiler(traq::SpoilerOptions {
                delimiter: Some(traq::SpoilerDelimiter::Bang),
            }))
            .with(traq::references())
            .with(traq::stamp())
            .with(traq::spacing())
    });

    V1.clone()
}

impl Preset {
    pub const ALL: [Self; 2] = [Self::CommonMark, Self::TraqV1];

    pub const fn name(self) -> &'static str {
        match self {
            Self::CommonMark => "commonmark",
            Self::TraqV1 => "traq.v1",
        }
    }

    pub const fn order_key(self) -> &'static str {
        match self {
            Self::CommonMark => markdown_commonmark_features::ORDER,
            Self::TraqV1 => "traq/v1",
        }
    }

    pub fn selection(self) -> Grammar {
        match self {
            Self::CommonMark => markdown_commonmark_features::commonmark(),
            Self::TraqV1 => v1(),
        }
    }

    pub fn builder(self) -> GrammarBuilder {
        match self {
            Self::CommonMark => markdown_commonmark_features::builder(),
            Self::TraqV1 => self
                .selection()
                .builder(syntax_catalog())
                .expect("valid traQ profile"),
        }
    }

    pub fn grammar(self) -> &'static CompiledRules {
        static V1: LazyLock<CompiledRules> =
            LazyLock::new(|| Preset::TraqV1.builder().build().expect("valid V1 profile"));

        match self {
            Self::CommonMark => markdown_commonmark_features::grammar(),
            Self::TraqV1 => &V1,
        }
    }

    pub fn parser(self) -> Parser {
        Parser::new(self.grammar())
    }
}
