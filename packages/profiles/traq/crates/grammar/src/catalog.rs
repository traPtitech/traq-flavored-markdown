//! The profile chooses plugin families and the precedence of their rules.

use crate::Preset;
use markdown_commonmark_syntax::rules as commonmark;
use markdown_extensions_syntax::rules as extensions;
use markdown_grammar::{Catalog, CatalogBuilder, RuleOrder};
use markdown_parser::BuildError;
use markdown_traq_contracts::Feature;
use markdown_traq_syntax::rules as traq;
use std::sync::LazyLock;

fn v1_order() -> Result<RuleOrder, BuildError> {
    let mut order = markdown_standard_features::rule_order()?;
    order.block().before(commonmark::BLANK, [traq::BLANK])?;

    let mut inline = order.inline();
    inline.before(extensions::STRIKETHROUGH, [traq::SPOILER])?;
    inline.before(commonmark::LINK, [traq::JSON_REFERENCE])?;
    inline.before(extensions::INLINE_LINKIFY, [traq::STAMP])?;

    Ok(order)
}

fn register_traq(builder: &mut CatalogBuilder) -> Result<(), BuildError> {
    for &feature in Feature::ALL {
        let plugin = markdown_traq_syntax::plugin(feature);
        let mut registration = builder.export_plugin(Feature::GROUP, feature.member(), plugin)?;

        for &(name, variant) in markdown_traq_syntax::variants(feature) {
            registration.variant(name, variant)?;
        }
    }

    builder.register_order(Preset::TraqV1.order_key(), v1_order()?)
}

fn build_catalog() -> Result<Catalog, BuildError> {
    let mut builder = CatalogBuilder::new();

    markdown_commonmark_features::register(&mut builder)?;
    markdown_standard_features::register_plugins(&mut builder)?;
    register_traq(&mut builder)?;

    builder.build()
}

pub fn syntax_catalog() -> &'static Catalog {
    static CATALOG: LazyLock<Catalog> =
        LazyLock::new(|| build_catalog().expect("valid traQ syntax catalog"));

    &CATALOG
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn registration_order_preserves_catalog_metadata_and_parsing() {
        let mut builder = CatalogBuilder::new();
        register_traq(&mut builder).unwrap();
        markdown_standard_features::register_plugins(&mut builder).unwrap();
        markdown_commonmark_features::register(&mut builder).unwrap();

        let reversed = builder.build().unwrap();
        let selection = Preset::TraqV1.selection();

        assert_eq!(
            markdown_grammar::GrammarCatalog::from(&reversed),
            markdown_grammar::GrammarCatalog::from(syntax_catalog())
        );

        let reordered = selection.builder(&reversed).unwrap();
        let original = selection.builder(syntax_catalog()).unwrap();
        assert_eq!(reordered.describe().unwrap(), original.describe().unwrap());

        let source = "!!secret!! ==mark== :stamp:";
        assert_eq!(
            reordered.build_parser().unwrap().parse(source).unwrap(),
            original.build_parser().unwrap().parse(source).unwrap()
        );
    }
}
