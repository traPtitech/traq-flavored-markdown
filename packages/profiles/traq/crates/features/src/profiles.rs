//! Profile policy owns feature order and rule precedence together.

#[cfg(feature = "syntax")]
use markdown_runtime_grammar::GrammarRecipe;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum GrammarProfile {
    Commonmark,
    TraqV1,
}

#[cfg(feature = "syntax")]
impl GrammarProfile {
    pub fn recipe(self) -> &'static GrammarRecipe {
        use std::sync::LazyLock;

        static COMMONMARK: LazyLock<GrammarRecipe> = LazyLock::new(|| {
            serde_json::from_str(r#"{
                "plugins": ["commonmark/core", "commonmark/html"],
                "before": [
                    {"phase": "inline", "rule": "commonmark/html/html", "anchor": "commonmark/core/entity"},
                    {"phase": "block", "rule": "commonmark/html/html", "anchor": "commonmark/core/heading"}
                ]
            }"#).expect("valid CommonMark profile")
        });
        static TRAQ_V1: LazyLock<GrammarRecipe> = LazyLock::new(|| {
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
    ) -> Result<markdown_parser::GrammarBuilder, markdown_parser::BuildError> {
        self.recipe().builder(|name| {
            let (group, member) = name.split_once('/')?;
            crate::all()
                .iter()
                .find(|feature| feature.export.group == group && feature.export.member == member)
                .map(|feature| (feature.syntax)())
        })
    }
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
