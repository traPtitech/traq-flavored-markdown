//! Shared wire contract for the parser's optional source facts.
use serde::Serialize;

#[derive(Debug, Serialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SyntaxSpan {
    pub start: u32,
    pub end: u32,
}

#[derive(Debug, Serialize, schemars::JsonSchema)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum SyntaxMarker {
    Open {
        spans: Vec<SyntaxSpan>,
    },
    Close {
        spans: Vec<SyntaxSpan>,
    },
    Prefix {
        spans: Vec<SyntaxSpan>,
        columns: u32,
        text: String,
    },
    Info {
        spans: Vec<SyntaxSpan>,
    },
    Separator {
        spans: Vec<SyntaxSpan>,
    },
    Definition {
        spans: Vec<SyntaxSpan>,
    },
}

#[derive(Debug, Serialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SourceSyntax {
    pub content: Vec<SyntaxSpan>,
    pub markers: Vec<SyntaxMarker>,
}

#[derive(Debug, Serialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SyntaxRecords {
    /// Exactly one record per AST node, in preorder, including null facts.
    pub nodes: Vec<Option<SourceSyntax>>,
    pub detached: Vec<SyntaxMarker>,
}
