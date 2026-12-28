//! Profile policy owns feature selection and versioned rule precedence.

#[cfg(feature = "syntax")]
use markdown_grammar::{Catalog, CatalogBuilder, Grammar, GrammarConfigurationError, RuleOrder};
#[cfg(feature = "syntax")]
use std::sync::LazyLock;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum GrammarProfile {
    Commonmark,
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

#[cfg(feature = "syntax")]
impl std::str::FromStr for GrammarProfile {
    type Err = UnknownPreset;

    fn from_str(name: &str) -> Result<Self, Self::Err> {
        Self::ALL
            .into_iter()
            .find(|profile| profile.preset_name() == name)
            .ok_or_else(|| UnknownPreset(name.to_owned()))
    }
}

#[cfg(feature = "syntax")]
pub fn minimal() -> Grammar {
    markdown_commonmark_features::minimal(GrammarProfile::TraqV1.order_key())
}

#[cfg(feature = "syntax")]
pub fn v1() -> Grammar {
    use crate::plugins::{commonmark, extensions, traq};

    static V1: LazyLock<Grammar> = LazyLock::new(|| {
        markdown_commonmark_features::commonmark()
            .with_order(GrammarProfile::TraqV1.order_key())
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

#[cfg(feature = "syntax")]
impl GrammarProfile {
    pub const ALL: [Self; 2] = [Self::Commonmark, Self::TraqV1];

    pub const fn preset_name(self) -> &'static str {
        match self {
            Self::Commonmark => "commonmark",
            Self::TraqV1 => "traq.v1",
        }
    }

    pub const fn order_key(self) -> &'static str {
        match self {
            Self::Commonmark => markdown_commonmark_features::ORDER,
            Self::TraqV1 => "traq/v1",
        }
    }

    pub fn selection(self) -> Grammar {
        match self {
            Self::Commonmark => markdown_commonmark_features::commonmark(),
            Self::TraqV1 => v1(),
        }
    }

    pub fn rule_order(self) -> Result<RuleOrder, markdown_parser::BuildError> {
        use markdown_commonmark_features::order;
        use markdown_extensions_syntax::rules;
        use markdown_parser::grammar::RuleId;

        if self == Self::Commonmark {
            return order::commonmark();
        }

        let mut order = markdown_standard_features::rule_order()?;

        order.block().before(
            RuleId::new("commonmark/core", "blank"),
            [RuleId::new("traq/spacing", "blank")],
        )?;

        let mut inline = order.inline();

        inline.before(
            rules::STRIKETHROUGH,
            [RuleId::new("traq/spoiler", "spoiler")],
        )?;

        inline.before(
            RuleId::new("commonmark/link", "link"),
            [RuleId::new("traq/references", "json_reference")],
        )?;

        inline.before(rules::INLINE_LINKIFY, [RuleId::new("traq/stamp", "stamp")])?;

        Ok(order)
    }

    pub fn grammar_builder(
        self,
    ) -> Result<markdown_parser::GrammarBuilder, GrammarConfigurationError> {
        let catalog = match self {
            Self::Commonmark => markdown_commonmark_features::catalog(),
            Self::TraqV1 => syntax_catalog(),
        };

        self.selection().builder(catalog)
    }
}

#[cfg(feature = "syntax")]
fn build_syntax_catalog() -> Result<Catalog, markdown_parser::BuildError> {
    let mut builder = CatalogBuilder::new();

    for feature in crate::all() {
        let mut registration = builder.export_plugin(
            feature.export.group,
            feature.export.member,
            (feature.syntax)(),
        )?;

        if feature.id == crate::FeatureId::Spoiler {
            for delimiter in markdown_traq_contracts::SpoilerDelimiter::ALL {
                let plugin = markdown_traq_syntax::spoiler::plugin_for(delimiter);
                registration.variant(delimiter.variant(), plugin)?;
            }
        }
    }

    markdown_commonmark_features::register_features(&mut builder)?;

    for profile in GrammarProfile::ALL {
        builder.register_order(profile.order_key(), profile.rule_order()?)?;
    }

    builder.build()
}

#[cfg(feature = "syntax")]
pub fn syntax_catalog() -> &'static Catalog {
    static CATALOG: LazyLock<Catalog> =
        LazyLock::new(|| build_syntax_catalog().expect("valid traQ syntax catalog"));

    &CATALOG
}

/// Rendering profiles cannot be passed to grammar construction.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TextProfile {
    Traq,
}

#[cfg(feature = "text")]
impl TextProfile {
    pub fn features(self) -> &'static [crate::TextFeature] {
        use crate::TextFeature::*;

        match self {
            Self::Traq => &[
                Core,
                Html,
                Math,
                Mark,
                Strikethrough,
                Table,
                References,
                Stamp,
                Spoiler,
                Spacing,
            ],
        }
    }
}
