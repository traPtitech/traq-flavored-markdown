#![doc = include_str!("../../../README.md")]
#![forbid(unsafe_code)]

use markdown_extensions_syntax::{linkify, mark, math, strikethrough, table};
use markdown_grammar::{Catalog, CatalogBuilder};
use markdown_parser::BuildError;
use std::sync::LazyLock;

pub use markdown_commonmark_features::{commonmark, grammar, parser, plugins};
pub use markdown_grammar::{Grammar, GrammarConfigurationError, Plugin};
pub use markdown_runtime::output::{
    self, CompiledGrammar, Error, Output, Parser, SyntaxDocument, ast,
};
pub use markdown_runtime::{parse, parse_with_syntax};
pub use markdown_runtime_wire::{Error as WireError, ParseMode};

pub fn minimal() -> Grammar {
    markdown_commonmark_features::minimal("standard")
}

pub fn compile(grammar: &Grammar) -> Result<CompiledGrammar, GrammarConfigurationError> {
    CompiledGrammar::compile(catalog(), grammar)
}

fn build_catalog() -> Result<Catalog, BuildError> {
    let mut builder = CatalogBuilder::new();
    markdown_commonmark_features::register(&mut builder)?;

    let linkify = linkify::Syntax::with_tld_pattern(linkify::TldPattern::default());
    builder.export_plugin("extensions", "math", math::plugin())?;
    builder.export_plugin("extensions", "mark", mark::plugin())?;
    builder.export_plugin("extensions", "strikethrough", strikethrough::plugin())?;
    builder.export_plugin("extensions", "table", table::plugin())?;
    builder.export_plugin("extensions", "linkify", &linkify.plugin)?;

    builder.register_order("standard", markdown_commonmark_features::order::standard()?)?;

    builder.build()
}

pub fn catalog() -> &'static Catalog {
    static CATALOG: LazyLock<Catalog> =
        LazyLock::new(|| build_catalog().expect("valid standard catalog"));

    &CATALOG
}

pub fn compile_json(source: &str) -> Result<markdown_parser::CompiledRules, WireError> {
    markdown_runtime::compile(catalog(), source)
}
