use super::{Error, Evaluation, Output, Preparation, PreparedOutput, SyntaxDocument};
use markdown_grammar::{Catalog, GrammarConfiguration, GrammarConfigurationError};
use markdown_parser::{CompiledRules, ParseLimits, Parser as NativeParser};
use markdown_runtime_wire::ParseMode;
use std::sync::Arc;

/// A native grammar is shared by all its parsers independently of their outputs.
#[derive(Debug, Clone)]
pub struct CompiledGrammar {
    parser: NativeParser,
}

impl CompiledGrammar {
    pub fn compile(
        catalog: &Catalog,
        configuration: &GrammarConfiguration,
    ) -> Result<Self, GrammarConfigurationError> {
        Ok(Self::new(&configuration.compile(catalog)?))
    }

    pub fn new(grammar: &CompiledRules) -> Self {
        Self {
            parser: NativeParser::new(grammar),
        }
    }

    #[must_use]
    pub fn with_limits(mut self, limits: ParseLimits) -> Self {
        self.parser = self.parser.with_limits(limits);
        self
    }

    pub fn with_output<O: Output>(&self, output: O) -> Result<Parser<O::Prepared>, Error> {
        let mut plan = Preparation::default();
        let output = output.prepare(&mut plan)?;

        Ok(Parser {
            parser: self.parser.clone(),
            output,
            syntax: plan.syntax,
            uses: plan.shared_uses(),
        })
    }
}

pub struct Parser<P> {
    parser: NativeParser,
    output: P,
    syntax: bool,
    uses: Vec<usize>,
}

impl<P: PreparedOutput> Parser<P> {
    pub fn parse(&self, source: &str) -> Result<P::Value, Error> {
        self.run(source, ParseMode::Document)
    }

    pub fn parse_inline(&self, source: &str) -> Result<P::Value, Error> {
        self.run(source, ParseMode::Inline)
    }

    fn run(&self, source: &str, mode: ParseMode) -> Result<P::Value, Error> {
        let (document, syntax) = if self.syntax {
            let parsed = crate::parse_syntax(&self.parser, source, mode).map_err(Error::Parse)?;

            (
                parsed.document().clone(),
                Some(SyntaxDocument(Arc::new(parsed))),
            )
        } else {
            let document =
                crate::parse_document(&self.parser, source, mode).map_err(Error::Parse)?;

            (document, None)
        };

        self.output
            .evaluate(&mut Evaluation::new(document, syntax, &self.uses))
    }
}
