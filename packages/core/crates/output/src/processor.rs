use crate::{Error, Evaluation, Output, Preparation, PreparedOutput, SyntaxDocument};
use markdown_parser::Document;

/// Syntax records always travel with the tree that owns their node identities.
#[derive(Debug, Clone, Copy)]
pub enum DocumentInput<'a> {
    Plain(&'a Document),
    WithSyntax(&'a SyntaxDocument),
}

impl<'a> From<&'a Document> for DocumentInput<'a> {
    fn from(document: &'a Document) -> Self {
        Self::Plain(document)
    }
}

impl<'a> From<&'a SyntaxDocument> for DocumentInput<'a> {
    fn from(document: &'a SyntaxDocument) -> Self {
        Self::WithSyntax(document)
    }
}

/// A reusable output plan independent of any grammar.
pub struct Processor<P> {
    output: P,
    requires_syntax: bool,
    shared_uses: Vec<usize>,
}

impl<P: PreparedOutput> Processor<P> {
    pub fn prepare<O: Output<Prepared = P>>(output: O) -> Result<Self, Error> {
        let mut plan = Preparation::default();
        let output = output.prepare(&mut plan)?;

        Ok(Self {
            output,
            requires_syntax: plan.syntax,
            shared_uses: plan.shared_uses(),
        })
    }

    pub fn requires_syntax(&self) -> bool {
        self.requires_syntax
    }

    pub fn process<'a>(&self, input: impl Into<DocumentInput<'a>>) -> Result<P::Value, Error> {
        let input = input.into();

        // Check the entire plan before an earlier tuple member can run user code.
        if self.requires_syntax && matches!(input, DocumentInput::Plain(_)) {
            return Err(Error::MissingSyntax);
        }

        self.output
            .evaluate(&mut Evaluation::new(input, &self.shared_uses))
    }
}
