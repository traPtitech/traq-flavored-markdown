//! Composable CommonMark and traQ syntax distribution.
#![doc = include_str!("../README.md")]
#![forbid(unsafe_code)]

mod catalog;
pub mod plugins;
mod presets;

pub use catalog::syntax_catalog;
pub use presets::{Preset, UnknownPreset, minimal, v1};

pub use markdown_commonmark_features::commonmark;
pub use markdown_grammar::{Grammar, GrammarCatalog, GrammarConfigurationError, Plugin};

pub mod syntax {
    pub use markdown_commonmark_syntax as commonmark;
    pub use markdown_extensions_syntax as extensions;
    pub use markdown_traq_syntax as traq;
}

pub use markdown_parser::syntax::{MarkerKind, ParsedSyntax, SourceSyntax, SyntaxMarker};
pub use markdown_parser::{
    AnyPayload, BuildError, CompiledRules, Document, DocumentBuilder, GrammarBuilder, Node, NodeId,
    NodeInput, NodeRole, ParseError, ParseLimits, ParsePhase, ParseResource, Parser, Span,
    SyntaxPlugin, ValidationLimits, grammar, rules, source,
};

pub fn feature_contracts() -> impl Iterator<Item = &'static markdown_definitions::FeatureContract> {
    use markdown_commonmark_contracts::Feature as CommonMark;
    use markdown_extensions_contracts::Feature as Extension;
    use markdown_traq_contracts::Feature as Traq;

    CommonMark::ALL
        .iter()
        .map(|feature| feature.contract())
        .chain(Extension::ALL.iter().map(|feature| feature.contract()))
        .chain(Traq::ALL.iter().map(|feature| feature.contract()))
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

        for contract in feature_contracts() {
            for payload in &contract.payloads {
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

    #[test]
    fn profile_orders_are_complete_and_unambiguous() {
        let mut names = HashSet::new();

        for profile in Preset::ALL {
            assert!(names.insert(profile.name()));
            assert_eq!(profile.selection().order(), profile.order_key());
            assert!(profile.builder().build().is_ok());
        }

        let published = markdown_commonmark_features::catalog()
            .exports()
            .plugins
            .get("commonmark")
            .unwrap();
        let commonmark = Preset::CommonMark.selection();
        let mut selections = commonmark.plugins();

        assert_eq!(selections.len(), published.len());
        assert!(selections.all(|selection| {
            selection
                .key()
                .strip_prefix("commonmark/")
                .is_some_and(|key| published.contains_key(key))
        }));

        assert!(
            !Preset::TraqV1
                .selection()
                .plugins()
                .any(|selection| selection.key() == "commonmark/html")
        );
    }

    #[test]
    fn v1_selects_each_published_extension() {
        use markdown_extensions_contracts::Feature;

        let v1 = Preset::TraqV1.selection();
        let published = &syntax_catalog().exports().plugins["extensions"];

        for &feature in Feature::ALL {
            assert!(published.contains_key(feature.member()));
            assert!(v1.plugins().any(|plugin| plugin.key() == feature.key()));
        }

        assert_eq!(published.len(), Feature::ALL.len());
    }

    #[test]
    fn catalog_exports_match_plugin_declarations() {
        for contract in feature_contracts() {
            let declaration = contract.declaration;
            let group = declaration.namespace().unwrap().name();
            assert!(syntax_catalog().exports().plugins[group].contains_key(declaration.name()));
        }

        let check = |plugin: &SyntaxPlugin, contract: &markdown_definitions::FeatureContract| {
            let declaration = contract.declaration;
            assert_eq!(plugin.name(), declaration.name());
            assert_eq!(plugin.namespace(), declaration.namespace());
        };

        use markdown_commonmark_contracts::Feature as CommonMark;
        let core = &markdown_commonmark_features::syntax().core;
        check(core, CommonMark::Core.contract());
        check(
            markdown_commonmark_syntax::html::plugin(),
            CommonMark::Html.contract(),
        );
        assert!(Preset::TraqV1.builder().registration(core).is_some());

        for &feature in markdown_traq_contracts::Feature::ALL {
            check(markdown_traq_syntax::plugin(feature), feature.contract());
        }

        for &feature in markdown_extensions_contracts::Feature::ALL {
            check(
                markdown_extensions_syntax::plugin(feature),
                feature.contract(),
            );
        }
    }
}
