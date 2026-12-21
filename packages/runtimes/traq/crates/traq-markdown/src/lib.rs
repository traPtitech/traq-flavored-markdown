#![doc = include_str!("../README.md")]
#![forbid(unsafe_code)]

mod references;
pub use references::{
    ReferenceEmbeddingCandidate, ReferenceEmbeddingPlan, plan_reference_embedding,
    unembed_references,
};

pub use markdown_ast::{
    Children, Document, Node, NodeId, NodeRole, SourceEdit, SourceError, SourceText, Span,
    ValidationLimits, Visit,
};
pub use traq_markdown_grammar::{
    BuildError, Grammar, GrammarBuilder, MarkerKind, ParseError, ParseLimits, ParsePhase,
    ParseResource, ParsedSyntax, Parser, SourceSyntax, SyntaxMarker,
    presets::{commonmark, traq::v1},
    syntax,
};
pub use traq_markdown_processing::{
    Error as ProcessingError, ErrorCategory, References,
    extraction::{MessageExtraction, MessageExtractor, MessageExtractorOptions},
    rendering::{PlainTextRenderer, PlainTextRendererOptions, WhitespacePolicy},
};

/// Typed node payloads for inspecting a document.
pub mod nodes {
    pub use markdown_commonmark_contracts as commonmark;
    pub use markdown_extensions_contracts as extensions;
    pub use markdown_traq_contracts as traq;
}
