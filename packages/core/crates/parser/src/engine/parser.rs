use super::{
    Budget, CompiledRules, ParseError, ParseLimits, ParseResource, ParseState, block, inline,
    source::SourceView,
    syntax::{ParsedSyntax, SyntaxCapture, SyntaxTable},
};
use markdown_ast::{Document, DocumentBuilder, ValidationErrorKind, ValidationLimits};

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
        mut capture: SyntaxCapture,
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

        let mut budget = Budget::new(self.limits);
        let mut state = ParseState::default();

        let children = match mode {
            Mode::Inline => inline::parse(&view, rules, &mut budget, &state)?,
            Mode::Document => block::parse(&view, rules, &mut budget, &mut state, &mut capture)?,
        };

        let (nodes, syntax) = children.into_parts(capture.enabled())?;

        let remaining_work = budget.remaining_work();

        let document = DocumentBuilder::from_nodes(source.into(), nodes)
            .finish_with_limits(ValidationLimits {
                nodes: self.limits.document.nodes.min(remaining_work),
                ..self.limits.document
            })
            .map_err(|error| {
                let resource = match error.kind {
                    ValidationErrorKind::SourceBytes => ParseResource::SourceBytes,
                    ValidationErrorKind::PayloadBytes => ParseResource::PayloadBytes,
                    ValidationErrorKind::Nodes if remaining_work <= self.limits.document.nodes => {
                        ParseResource::Work
                    }
                    ValidationErrorKind::Nodes => ParseResource::Nodes,
                    ValidationErrorKind::Depth => ParseResource::Depth,
                    _ => return ParseError::InvalidDocument(error),
                };

                // Final node validation consumes the remainder of the parser work budget.
                let actual = if resource == ParseResource::Work {
                    error
                        .actual
                        .and_then(|nodes| (self.limits.work - remaining_work).checked_add(nodes))
                } else {
                    error.actual
                };

                ParseError::ResourceLimit {
                    resource,
                    limit: resource.limit(self.limits),
                    actual,
                    validation: Some(Box::new(error)),
                }
            })?;

        budget.spend(document.node_count())?;

        let syntax = match capture {
            SyntaxCapture::Enabled(detached) => {
                SyntaxTable::finish(syntax, detached, &document, &mut budget)?
            }
            SyntaxCapture::Disabled => SyntaxTable::default(),
        };

        Ok(ParsedSyntax { document, syntax })
    }
}
