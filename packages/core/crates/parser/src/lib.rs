//! Reusable parsing mechanics. Syntax and node contracts are supplied by plugins.
#![forbid(unsafe_code)]
#![doc = include_str!("../README.md")]

mod engine;
pub use engine::{ParseError, ParseLimits, ParsePhase, ParseResource, Parser};
pub use grammar::{BuildError, CompiledRules, GrammarBuilder, SyntaxPlugin};

pub type Result<T> = std::result::Result<T, ParseError>;
pub type BuildResult<T> = std::result::Result<T, BuildError>;

pub use markdown_ast::{
    AnyPayload, Children, Document, DocumentBuilder, Node, NodeData, NodeId, NodeInput, NodeRole,
    Span, ValidationLimits,
};

pub use markdown_definitions::RegistrationHandle;

/// Node declarations and payload contracts for syntax plugins.
pub mod nodes {
    pub use markdown_ast::{
        ChildArity, ChildStructure, NodeData, NodeInput, NodeRole, NodeStructure, PayloadError,
        PayloadFields, PayloadLength, PayloadType,
    };
    pub use markdown_definitions::{WireTypeKey, node, payload};
}

/// Rule composition and shared implementation snapshots.
pub mod grammar {
    pub use crate::engine::block::BlockDefinition as Block;
    pub use crate::engine::inline::{InlineDefinition as Inline, TextDefinition as Text};
    pub use crate::engine::{
        BuildError, CompiledRules, GrammarBuilder, ResolvedRules, SyntaxPlugin,
    };
    pub use crate::engine::{RuleId, RuleKey, RulePhase};
    pub use markdown_definitions::{PluginDeclaration, PluginGroup};
}

/// Extension-facing rule inputs, matches, and per-parse state.
pub mod rules {
    pub use crate::engine::{Budget, ParseState, Rule, SyntaxRule};
    pub use crate::engine::{block, inline};
}

/// Checked coordinates and source views supplied to syntax rules.
pub use engine::source;

/// Optional parser-owned source facts accompanying a parsed document.
pub use engine::syntax;
