//! Composable CommonMark and traQ syntax distribution.
#![doc = include_str!("../README.md")]
#![forbid(unsafe_code)]

pub mod bindings;
pub mod presets;

pub use markdown_commonmark_features::commonmark;
pub use markdown_grammar::{Grammar, GrammarConfigurationError, Plugin};
pub use traq_markdown_features::{minimal, plugins, v1};

pub mod syntax {
    pub use markdown_commonmark_syntax as commonmark;
    pub use markdown_extensions_syntax as extensions;
    pub use markdown_traq_syntax as traq;
}

pub use markdown_parser::syntax::{MarkerKind, ParsedSyntax, SourceSyntax, SyntaxMarker};
pub use markdown_parser::{
    AnyPayload, BuildError, CompiledRules, Document, DocumentBuilder, GrammarBuilder, Node, NodeId,
    NodeInput, NodeRole, ParseError, ParseLimits, ParsePhase, ParseResource, Parser, Span,
    SyntaxPlugin, ValidationLimits, grammar, rules, source,
};
