use super::{Error, Evaluation, Output, Preparation, PreparedOutput};
use markdown_parser::{
    Document, Node,
    syntax::{ParsedSyntax, SourceSyntax, SyntaxMarker},
};
use std::{ops::Deref, sync::Arc};

/// The tree is shared with every ordinary AST output of the same parse.
#[derive(Debug, Clone, PartialEq)]
pub struct SyntaxDocument(pub(super) Arc<ParsedSyntax>);

impl Deref for SyntaxDocument {
    type Target = Document;

    fn deref(&self) -> &Document {
        self.0.document()
    }
}

impl SyntaxDocument {
    pub fn syntax_for(&self, node: Node<'_>) -> Option<&SourceSyntax> {
        self.0.syntax_for(node)
    }

    pub fn detached_markers(&self) -> &[SyntaxMarker] {
        self.0.detached()
    }
}

#[derive(Debug, Clone, Copy)]
pub struct Ast;

pub fn ast() -> Ast {
    Ast
}

impl Ast {
    pub fn with_syntax(self) -> AstWithSyntax {
        AstWithSyntax
    }
}

impl Output for Ast {
    type Value = Document;
    type Prepared = Self;

    fn prepare(self, _: &mut Preparation) -> Result<Self, Error> {
        Ok(self)
    }
}

impl PreparedOutput for Ast {
    type Value = Document;

    fn evaluate(&self, evaluation: &mut Evaluation<'_>) -> Result<Document, Error> {
        Ok(evaluation.document().clone())
    }
}

#[derive(Debug, Clone, Copy)]
pub struct AstWithSyntax;

impl Output for AstWithSyntax {
    type Value = SyntaxDocument;
    type Prepared = Self;

    fn prepare(self, plan: &mut Preparation) -> Result<Self, Error> {
        plan.require_syntax();
        Ok(self)
    }
}

impl PreparedOutput for AstWithSyntax {
    type Value = SyntaxDocument;

    fn evaluate(&self, evaluation: &mut Evaluation<'_>) -> Result<SyntaxDocument, Error> {
        evaluation.syntax().cloned().ok_or(Error::MissingSyntax)
    }
}
