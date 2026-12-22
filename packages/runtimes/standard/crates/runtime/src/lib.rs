#![doc = include_str!("../../../README.md")]
#![forbid(unsafe_code)]

use markdown_extensions_syntax::{linkify, mark, math, strikethrough, table};
use markdown_runtime_grammar::{Catalog, RuleOrder};
use std::sync::LazyLock;

pub use markdown_commonmark_features::{grammar, parser};
pub use markdown_runtime::output::{
    self, CompiledGrammar, Error, Output, Parser, SyntaxDocument, ast,
};
pub use markdown_runtime::{parse, parse_with_syntax};
pub use markdown_runtime_grammar::{
    GrammarConfiguration as Grammar, GrammarConfigurationError, PluginSelection,
};
pub use markdown_runtime_wire::{Error as WireError, ParseMode};

pub fn commonmark() -> Grammar {
    markdown_commonmark_features::recipe().clone()
}

pub fn compile(grammar: &Grammar) -> Result<CompiledGrammar, GrammarConfigurationError> {
    CompiledGrammar::compile(catalog(), grammar)
}

pub fn catalog() -> &'static Catalog {
    static CATALOG: LazyLock<Catalog> = LazyLock::new(|| {
        let mut catalog = Catalog::default();
        markdown_commonmark_features::register(&mut catalog);

        let linkify = linkify::Syntax::with_tld_pattern(linkify::TldPattern::default());
        catalog.export_plugin("extensions", "math", math::plugin());
        catalog.export_plugin("extensions", "mark", mark::plugin());
        catalog.export_plugin("extensions", "strikethrough", strikethrough::plugin());
        catalog.export_plugin("extensions", "table", table::plugin());
        catalog.export_plugin("extensions", "linkify", &linkify.plugin);

        let order: RuleOrder = serde_json::from_str(include_str!(concat!(
            env!("OUT_DIR"),
            "/order-standard.json"
        )))
        .expect("valid standard rule order");

        catalog
            .register_order("standard", order)
            .expect("registered standard rules");

        catalog
    });

    &CATALOG
}

pub fn compile_json(source: &str) -> Result<markdown_parser::Grammar, WireError> {
    markdown_runtime::compile(catalog(), source)
}
