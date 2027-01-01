use super::{
    CompiledRules, ParseError, ParseLimits, ParseResource, ParseState, block, inline,
    output::{Output, SyntaxCapture},
    source::SourceView,
    syntax::ParsedSyntax,
};
use markdown_ast::Document;

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct Parser {
    rules: CompiledRules,
    limits: ParseLimits,
}

enum Mode {
    Document,
    Inline,
}

impl Parser {
    pub fn new(rules: &CompiledRules) -> Self {
        Self {
            rules: rules.clone(),
            limits: ParseLimits::default(),
        }
    }

    #[must_use]
    pub fn with_limits(mut self, limits: ParseLimits) -> Self {
        self.limits = limits;
        self
    }

    pub fn parse(&self, source: &str) -> Result<Document, ParseError> {
        self.run(source, Mode::Document, SyntaxCapture::Disabled)
            .map(ParsedSyntax::into_document)
    }

    pub fn parse_inline(&self, source: &str) -> Result<Document, ParseError> {
        self.run(source, Mode::Inline, SyntaxCapture::Disabled)
            .map(ParsedSyntax::into_document)
    }

    pub fn parse_with_syntax(&self, source: &str) -> Result<ParsedSyntax, ParseError> {
        self.run(source, Mode::Document, SyntaxCapture::Enabled(vec![]))
    }

    pub fn parse_inline_with_syntax(&self, source: &str) -> Result<ParsedSyntax, ParseError> {
        self.run(source, Mode::Inline, SyntaxCapture::Enabled(vec![]))
    }

    fn run(
        &self,
        source: &str,
        mode: Mode,
        capture: SyntaxCapture,
    ) -> Result<ParsedSyntax, ParseError> {
        let rules = &self.rules;

        if source.len() > self.limits.document.source_bytes {
            return Err(ParseError::limit(
                ParseResource::SourceBytes,
                self.limits,
                Some(source.len()),
            ));
        }

        let mut view = SourceView::new(source);

        if capture.enabled() {
            view.capture_syntax();
        }

        let mut output = Output::new(self.limits, capture);

        let children = match mode {
            Mode::Inline => inline::parse(&view, rules, &mut output, &ParseState::default())?,
            Mode::Document => block::parse(&view, rules, &mut output, &mut ParseState::default())?,
        };

        output.finish(view.into_document_source(source), children)
    }
}
