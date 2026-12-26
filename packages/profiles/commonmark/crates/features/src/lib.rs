//! CommonMark grammar shared by native and catalog-based parsers.
#![forbid(unsafe_code)]

use markdown_commonmark_syntax::{Syntax, html};
use markdown_grammar::{Catalog, CatalogBuilder, GrammarConfiguration, RuleOrder};
use markdown_parser::{BuildError, CompiledRules, GrammarBuilder, Parser};
use std::sync::LazyLock;

pub fn syntax() -> &'static Syntax {
    static SYNTAX: LazyLock<Syntax> = LazyLock::new(Syntax::default);

    &SYNTAX
}

pub fn recipe() -> &'static GrammarConfiguration {
    static RECIPE: LazyLock<GrammarConfiguration> = LazyLock::new(|| {
        serde_json::from_str(include_str!("../../../recipes/commonmark.json"))
            .expect("valid CommonMark profile")
    });

    &RECIPE
}

pub fn rule_order() -> RuleOrder {
    serde_json::from_str(include_str!("../../../recipes/order.json"))
        .expect("valid CommonMark rule order")
}

pub fn register(builder: &mut CatalogBuilder) -> Result<(), BuildError> {
    builder.export_plugin("commonmark", "core", &syntax().core)?;
    register_features(builder)?;
    builder.export_plugin("commonmark", "html", html::plugin())?;
    builder.register_order(&recipe().order, rule_order())
}

pub fn register_features(builder: &mut CatalogBuilder) -> Result<(), BuildError> {
    for feature in syntax().features() {
        builder.export_plugin("commonmark", feature.name(), feature)?;
    }

    Ok(())
}

fn build_catalog() -> Result<Catalog, BuildError> {
    let mut builder = CatalogBuilder::new();
    register(&mut builder)?;
    builder.build()
}

pub fn catalog() -> &'static Catalog {
    static CATALOG: LazyLock<Catalog> =
        LazyLock::new(|| build_catalog().expect("valid CommonMark catalog"));

    &CATALOG
}

pub fn builder() -> GrammarBuilder {
    recipe()
        .builder(catalog())
        .expect("valid CommonMark profile")
}

pub fn grammar() -> &'static CompiledRules {
    static GRAMMAR: LazyLock<CompiledRules> =
        LazyLock::new(|| builder().build().expect("valid CommonMark profile"));

    &GRAMMAR
}

pub fn parser() -> Parser {
    Parser::new(grammar())
}
