//! Profile policy owns feature selection and versioned rule precedence.

#[cfg(feature = "syntax")]
use markdown_runtime_grammar::{
    Catalog, GrammarConfiguration, GrammarConfigurationError, RuleOrder,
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
        static COMMONMARK: LazyLock<GrammarConfiguration> = LazyLock::new(|| {
            serde_json::from_str(include_str!("../../../recipes/commonmark.json"))
                .expect("valid CommonMark profile")
        });
        static TRAQ_V1: LazyLock<GrammarConfiguration> = LazyLock::new(|| {
            serde_json::from_str(include_str!("../../../recipes/v1.json"))
                .expect("valid traQ v1 profile")
        });

        match self {
            Self::Commonmark => &COMMONMARK,
            Self::TraqV1 => &TRAQ_V1,
        }
    }

    pub fn grammar_builder(
        self,
    ) -> Result<markdown_parser::GrammarBuilder, GrammarConfigurationError> {
        self.recipe().builder(syntax_catalog())
    }
}

#[cfg(feature = "syntax")]
pub fn syntax_catalog() -> &'static Catalog {
    static CATALOG: LazyLock<Catalog> = LazyLock::new(|| {
        let mut catalog = Catalog::default();

        for feature in crate::all() {
            let id = catalog.plugin((feature.syntax)());
            let previous = catalog
                .exports_mut()
                .plugins
                .entry(feature.export.group.into())
                .or_default()
                .insert(feature.export.member.into(), id);
            assert!(previous.is_none(), "duplicate SDK feature export");

            if feature.id == crate::FeatureId::Spoiler {
                let bang = markdown_traq_syntax::spoiler::Delimiter::Bang.plugin();
                catalog
                    .register_variant(id, "bang", bang)
                    .expect("valid spoiler variant");
            }
        }

        for (name, json) in [
            (
                "commonmark",
                include_str!("../../../recipes/order-commonmark.json"),
            ),
            ("traq/v1", include_str!("../../../recipes/order-v1.json")),
        ] {
            let order: RuleOrder = serde_json::from_str(json).expect("valid rule order");
            catalog
                .register_order(name, order)
                .expect("registered profile rules");
        }

        catalog
    });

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
