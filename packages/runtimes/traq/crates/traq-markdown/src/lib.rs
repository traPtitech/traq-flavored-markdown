#![doc = include_str!("../README.md")]
#![forbid(unsafe_code)]

mod consumers;
pub mod references;
pub use consumers::{extract_message, plain_text};
pub use markdown_traq_contracts::ReferenceKind;
pub use traq_markdown_processing::embedding::{
    ReferenceEmbeddingCandidate, ReferenceEmbeddingPlan,
};

pub use markdown_ast::{
    Children, Document, Node, NodeId, NodeRole, SourceEdit, SourceError, SourceText, Span,
    ValidationLimits, Visit,
};
pub use markdown_output::{
    self as output, CompiledGrammar, Error, Output, Parser, Processor, SyntaxDocument, ast,
};
pub use traq_markdown_grammar::{
    BuildError, Grammar, GrammarBuilder, GrammarConfigurationError, MarkerKind, ParseError,
    ParseLimits, ParsePhase, ParseResource, Plugin, SourceSyntax, SyntaxMarker, commonmark,
    minimal, plugins, syntax, v1,
};
pub use traq_markdown_processing::{
    EmbeddedInfo, EmbeddedKind, Error as ProcessingError, ErrorCategory, References,
    extraction::{MessageExtraction, MessageExtractorOptions},
    rendering::{PlainTextRendererOptions, SpoilerPolicy, WhitespacePolicy},
};

#[derive(Debug, Default)]
pub struct Runtime;

impl Runtime {
    pub fn new() -> Self {
        Self
    }

    pub fn compile(&self, grammar: &Grammar) -> Result<CompiledGrammar, GrammarConfigurationError> {
        let rules = grammar.compile(traq_markdown_grammar::bindings::syntax_catalog())?;
        Ok(CompiledGrammar::new(&rules))
    }

    pub fn prepare<O: Output>(&self, output: O) -> Result<Processor<O::Prepared>, Error> {
        Processor::prepare(output)
    }
}

/// Typed node payloads for inspecting a document.
pub mod nodes {
    pub use markdown_commonmark_contracts as commonmark;
    pub use markdown_extensions_contracts as extensions;
    pub use markdown_traq_contracts as traq;
}
