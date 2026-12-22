#![doc = include_str!("../README.md")]
#![forbid(unsafe_code)]

mod consumers;
pub mod references;
pub use consumers::{MessageExtractor, PlainTextRenderer};
pub use references::{
    ReferenceEmbeddingCandidate, ReferenceEmbeddingPlan, plan_reference_embedding,
    unembed_references,
};

pub use markdown_ast::{
    Children, Document, Node, NodeId, NodeRole, SourceEdit, SourceError, SourceText, Span,
    ValidationLimits, Visit,
};
pub use markdown_runtime::output::{
    self, CompiledGrammar, Error, Output, Parser, SyntaxDocument, ast,
};
pub use traq_markdown_grammar::{
    BuildError, GrammarBuilder, MarkerKind, ParseError, ParseLimits, ParsePhase, ParseResource,
    SourceSyntax, SyntaxMarker,
    bindings::{GrammarConfiguration as Grammar, GrammarConfigurationError, PluginSelection},
    presets::{commonmark, traq::v1},
    syntax,
};
pub use traq_markdown_processing::{
    Error as ProcessingError, ErrorCategory, References,
    extraction::{MessageExtraction, MessageExtractorOptions},
    rendering::{PlainTextRendererOptions, WhitespacePolicy},
};

pub fn v1() -> Grammar {
    v1::recipe().clone()
}

pub fn compile(grammar: &Grammar) -> Result<CompiledGrammar, GrammarConfigurationError> {
    CompiledGrammar::compile(traq_markdown_grammar::bindings::syntax_catalog(), grammar)
}

/// Typed node payloads for inspecting a document.
pub mod nodes {
    pub use markdown_commonmark_contracts as commonmark;
    pub use markdown_extensions_contracts as extensions;
    pub use markdown_traq_contracts as traq;
}
