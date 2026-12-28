#![doc = include_str!("../../../README.md")]
#![forbid(unsafe_code)]

use markdown_grammar::{Catalog, CatalogBuilder};
use markdown_parser::BuildError;
use std::sync::LazyLock;

pub use markdown_commonmark_features::commonmark;
pub use markdown_grammar::{Grammar, GrammarConfigurationError, Plugin};
pub use markdown_output::{
    self as output, CompiledGrammar, Error, Output, Parser, Processor, SyntaxDocument, ast,
};

pub mod plugins {
    pub use markdown_commonmark_features::plugins::commonmark;
    pub use markdown_standard_features::extensions;
}

pub fn minimal() -> Grammar {
    markdown_commonmark_features::minimal(markdown_standard_features::ORDER)
}

#[derive(Debug, Default)]
pub struct Runtime;

impl Runtime {
    pub fn new() -> Self {
        Self
    }

    pub fn compile(&self, grammar: &Grammar) -> Result<CompiledGrammar, GrammarConfigurationError> {
        Ok(CompiledGrammar::new(&grammar.compile(catalog())?))
    }

    pub fn prepare<O: Output>(&self, output: O) -> Result<Processor<O::Prepared>, Error> {
        Processor::prepare(output)
    }
}

fn build_catalog() -> Result<Catalog, BuildError> {
    let mut builder = CatalogBuilder::new();
    markdown_commonmark_features::register(&mut builder)?;
    markdown_standard_features::register(&mut builder)?;

    builder.build()
}

pub fn catalog() -> &'static Catalog {
    static CATALOG: LazyLock<Catalog> =
        LazyLock::new(|| build_catalog().expect("valid standard catalog"));

    &CATALOG
}
