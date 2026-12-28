//! CommonMark grammar shared by native and catalog-based parsers.
#![forbid(unsafe_code)]

pub mod order;
pub mod plugins;

use markdown_commonmark_syntax::{Syntax, html};
use markdown_grammar::{Catalog, CatalogBuilder, Grammar};
use markdown_parser::{BuildError, CompiledRules, GrammarBuilder, Parser};
use std::sync::LazyLock;

pub const ORDER: &str = "commonmark";

pub fn syntax() -> &'static Syntax {
    static SYNTAX: LazyLock<Syntax> = LazyLock::new(Syntax::default);

    &SYNTAX
}

pub fn commonmark() -> Grammar {
    static COMMONMARK: LazyLock<Grammar> = LazyLock::new(|| {
        Grammar::of(ORDER, plugins::commonmark::ALL.iter().copied())
            .expect("valid CommonMark selection")
    });

    COMMONMARK.clone()
}

pub fn minimal(order: &str) -> Grammar {
    Grammar::of(order, [plugins::commonmark::core()]).expect("valid minimal selection")
}

pub fn register(builder: &mut CatalogBuilder) -> Result<(), BuildError> {
    builder.export_plugin("commonmark", "core", &syntax().core)?;
    register_features(builder)?;
    builder.export_plugin("commonmark", "html", html::plugin())?;
    builder.register_order(ORDER, order::commonmark()?)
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
    commonmark()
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
