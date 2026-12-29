//! SDK feature assembly. Contracts remain independent of syntax and rendering.
#![doc = include_str!("../README.md")]
#![forbid(unsafe_code)]

use markdown_definitions::FeatureContract;

#[cfg(feature = "syntax")]
pub mod plugins;

mod profiles;
mod registry;

#[cfg(feature = "syntax")]
pub use markdown_extensions_syntax::linkify_syntax as traq_linkify_syntax;
pub use profiles::{GrammarProfile, TextProfile, UnknownPreset};
#[cfg(feature = "syntax")]
pub use profiles::{minimal, syntax_catalog, v1};
pub use registry::{FeatureId, all};

#[cfg(feature = "text")]
mod text;

#[cfg(feature = "text")]
pub use text::TextFeature;

#[derive(Debug)]
pub struct Export {
    pub group: &'static str,
    pub member: &'static str,
}

/// One feature's contract, SDK export, and available implementations.
pub struct FeatureDefinition {
    pub id: FeatureId,
    pub export: Export,
    pub contract: &'static FeatureContract,
    #[cfg(feature = "syntax")]
    pub syntax: fn() -> &'static markdown_parser::grammar::SyntaxPlugin,
}

#[cfg(feature = "syntax")]
pub use markdown_commonmark_features::syntax as commonmark_syntax;

#[cfg(feature = "text")]
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
pub struct TextOptions {
    pub explicit_links: markdown_commonmark_text::ExplicitLinkStyle,
    pub math: markdown_extensions_text::math::Style,
}

#[cfg(feature = "text")]
impl TextOptions {
    pub fn traq() -> Self {
        Self {
            explicit_links: markdown_commonmark_text::ExplicitLinkStyle::LabelAndDestination,
            math: markdown_extensions_text::math::Style::DelimitedTex,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    use std::{
        any::TypeId,
        collections::{HashMap, HashSet},
    };

    #[test]
    fn every_registered_payload_belongs_to_exactly_one_feature() {
        let mut expected = HashMap::new();

        macro_rules! register {
            ($group:literal; $($ty:ty => $kind:literal),+ $(,)?) => {
                $(assert!(expected.insert(TypeId::of::<$ty>(), $kind).is_none());)+
            };
        }

        markdown_commonmark_contracts::node_catalog!(register);
        markdown_extensions_contracts::node_catalog!(register);
        markdown_traq_contracts::node_catalog!(register);
        let mut actual = HashMap::new();
        let mut exports = HashSet::new();
        let mut ids = HashSet::new();

        for feature in all() {
            assert!(ids.insert(feature.id));
            assert!(exports.insert((feature.export.group, feature.export.member)));

            for payload in &feature.contract.payloads {
                assert!(
                    actual
                        .insert(payload.native, payload.kind.as_str())
                        .is_none(),
                    "duplicate payload {}",
                    payload.kind
                );
            }
        }

        assert_eq!(actual, expected);
    }

    #[cfg(feature = "syntax")]
    #[test]
    fn profile_orders_are_complete_and_unambiguous() {
        let mut names = HashSet::new();

        for profile in GrammarProfile::ALL {
            assert!(names.insert(profile.preset_name()));
            assert_eq!(profile.selection().order(), profile.order_key());
            assert!(profile.grammar_builder().unwrap().build().is_ok());
        }

        let published = markdown_commonmark_features::catalog()
            .exports()
            .plugins
            .get("commonmark")
            .unwrap();
        let commonmark = GrammarProfile::Commonmark.selection();
        let mut selections = commonmark.plugins();

        assert_eq!(selections.len(), published.len());
        assert!(selections.all(|selection| {
            selection
                .key()
                .strip_prefix("commonmark/")
                .is_some_and(|key| published.contains_key(key))
        }));

        assert!(
            !GrammarProfile::TraqV1
                .selection()
                .plugins()
                .any(|selection| selection.key() == "commonmark/html")
        );
    }

    #[cfg(feature = "syntax")]
    #[test]
    fn v1_selects_each_published_extension() {
        use markdown_extensions_contracts::Feature;

        let v1 = GrammarProfile::TraqV1.selection();
        let published = &syntax_catalog().exports().plugins["extensions"];

        for &feature in Feature::ALL {
            assert!(published.contains_key(feature.member()));
            assert!(v1.plugins().any(|plugin| plugin.key() == feature.key()));
        }

        assert_eq!(published.len(), Feature::ALL.len());
    }

    #[cfg(feature = "syntax")]
    #[test]
    fn syntax_implementations_share_declared_namespaces_and_commonmark_identity() {
        for feature in all() {
            let plugin = (feature.syntax)();

            assert_eq!(plugin.name(), feature.contract.declaration.name());
            assert_eq!(plugin.namespace(), feature.contract.declaration.namespace());
        }

        assert!(std::ptr::eq(
            (FeatureId::Core.definition().syntax)(),
            &commonmark_syntax().core
        ));
    }

    #[cfg(feature = "text")]
    #[test]
    fn selected_text_features_have_nonconflicting_implementations() {
        let mut builder = markdown_renderer::RenderPresetBuilder::new();

        for feature in TextProfile::Traq.features() {
            builder.add(&feature.plugin(TextOptions::traq())).unwrap();
        }

        builder.build().unwrap();
    }
}
