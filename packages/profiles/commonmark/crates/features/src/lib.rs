//! CommonMark grammar shared by native and catalog-based parsers.
#![forbid(unsafe_code)]

use markdown_commonmark_syntax::{Syntax, html};
use markdown_grammar::{Catalog, GrammarConfiguration, RuleOrder};
use markdown_parser::{CompiledRules, GrammarBuilder, Parser};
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

pub fn register(catalog: &mut Catalog) {
    catalog.export_plugin("commonmark", "core", &syntax().plugin);
    catalog.export_plugin("commonmark", "html", html::plugin());
    catalog
        .register_order(&recipe().order, rule_order())
        .expect("registered CommonMark rules");
}

pub fn catalog() -> &'static Catalog {
    static CATALOG: LazyLock<Catalog> = LazyLock::new(|| {
        let mut catalog = Catalog::default();
        register(&mut catalog);

        catalog
    });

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
