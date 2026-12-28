use crate::{Error, Output, PreparedOutput, Processor, SyntaxDocument};
use markdown_parser::{CompiledRules, ParseLimits, Parser as NativeParser};

/// Parsers share the compiled rules and prepare their own outputs.
#[derive(Debug, Clone)]
pub struct CompiledGrammar {
    parser: NativeParser,
}

impl CompiledGrammar {
    pub fn new(rules: &CompiledRules) -> Self {
        Self {
            parser: NativeParser::new(rules),
        }
    }

    #[must_use]
    pub fn with_limits(mut self, limits: ParseLimits) -> Self {
        self.parser = self.parser.with_limits(limits);
        self
    }

    pub fn with_output<O: Output>(&self, output: O) -> Result<Parser<O::Prepared>, Error> {
        Ok(Parser {
            parser: self.parser.clone(),
            processor: Processor::prepare(output)?,
        })
    }
}

pub struct Parser<P> {
    parser: NativeParser,
    processor: Processor<P>,
}

impl<P: PreparedOutput> Parser<P> {
    pub fn parse(&self, source: &str) -> Result<P::Value, Error> {
        if self.processor.requires_syntax() {
            let parsed = self
                .parser
                .parse_with_syntax(source)
                .map_err(Error::Parse)?;

            self.processor.process(&SyntaxDocument(parsed.into()))
        } else {
            let document = self.parser.parse(source).map_err(Error::Parse)?;
            self.processor.process(&document)
        }
    }

    pub fn parse_inline(&self, source: &str) -> Result<P::Value, Error> {
        if self.processor.requires_syntax() {
            let parsed = self
                .parser
                .parse_inline_with_syntax(source)
                .map_err(Error::Parse)?;

            self.processor.process(&SyntaxDocument(parsed.into()))
        } else {
            let document = self.parser.parse_inline(source).map_err(Error::Parse)?;
            self.processor.process(&document)
        }
    }
}
