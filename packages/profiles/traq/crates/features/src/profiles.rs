//! Profile policy owns feature selection and versioned rule precedence.

#[cfg(feature = "syntax")]
use markdown_grammar::{
    Catalog, CatalogBuilder, GrammarConfiguration, GrammarConfigurationError, RuleOrder,
};
#[cfg(feature = "syntax")]
use std::sync::LazyLock;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum GrammarProfile {
    Commonmark,
    TraqV1,
}

#[cfg(feature = "syntax")]
impl GrammarProfile {
    pub fn recipe(self) -> &'static GrammarConfiguration {
        static TRAQ_V1: LazyLock<GrammarConfiguration> = LazyLock::new(|| {
            serde_json::from_str(include_str!(concat!(env!("OUT_DIR"), "/v1.json")))
                .expect("valid traQ v1 profile")
        });

        match self {
            Self::Commonmark => markdown_commonmark_features::recipe(),
            Self::TraqV1 => &TRAQ_V1,
        }
    }

    pub fn rule_order(self) -> RuleOrder {
        match self {
            Self::Commonmark => markdown_commonmark_features::rule_order(),
            Self::TraqV1 => {
                serde_json::from_str(include_str!(concat!(env!("OUT_DIR"), "/order-v1.json")))
                    .expect("valid traQ v1 rule order")
            }
        }
    }

    pub fn grammar_builder(
        self,
    ) -> Result<markdown_parser::GrammarBuilder, GrammarConfigurationError> {
        let catalog = match self {
            Self::Commonmark => markdown_commonmark_features::catalog(),
            Self::TraqV1 => syntax_catalog(),
        };

        self.recipe().builder(catalog)
    }
}

#[cfg(feature = "syntax")]
fn build_syntax_catalog() -> Result<Catalog, markdown_parser::BuildError> {
    let mut builder = CatalogBuilder::new();

    for feature in crate::all() {
        let id = builder.export_plugin(
            feature.export.group,
            feature.export.member,
            (feature.syntax)(),
        )?;

        if feature.id == crate::FeatureId::Spoiler {
            let bang = markdown_traq_syntax::spoiler::Delimiter::Bang.plugin();
            builder.register_variant(id, "bang", bang)?;
        }
    }

    markdown_commonmark_features::register_features(&mut builder)?;

    for profile in [GrammarProfile::Commonmark, GrammarProfile::TraqV1] {
        builder.register_order(&profile.recipe().order, profile.rule_order())?;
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
