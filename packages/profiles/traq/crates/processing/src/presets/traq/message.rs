//! Source-preserving message text and attachment/citation extraction from one AST.
use super::labels;
use crate::links::{Target, TraqUrlClassifier};
use markdown_ast::{SourceEdit, Span};
use markdown_commonmark_contracts::{Link, LinkForm};
use markdown_traq_contracts::{Embedding, EmbeddingKind, Reference};

#[derive(Debug, Default, PartialEq)]
pub struct Message {
    pub source_text: String,
    pub attachments: Vec<String>,
    pub citations: Vec<String>,
}

impl Message {
    fn record(&mut self, target: Target) {
        let ids = match target.kind {
            EmbeddingKind::File => &mut self.attachments,
            EmbeddingKind::Message => &mut self.citations,
        };

        ids.push(target.id.to_string());
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct Extractor {
    links: TraqUrlClassifier,
}

impl Extractor {
    /// The origin is limited to 2,048 UTF-8 bytes, as in the combined extractor.
    pub fn new(origin: &str) -> crate::Result<Self> {
        Ok(Self {
            links: TraqUrlClassifier::new(origin)?,
        })
    }

    /// Reuse an immutable validation, including explicitly configured tree limits.
    pub fn extract(&self, document: &markdown_ast::Document) -> crate::Result<Message> {
        markdown_extractor::collect(document, Collector::new(self))
    }
}

fn link_span(span: Span, source: &str) -> Span {
    let raw = &source[span.start..span.end];

    if raw.starts_with('<') && raw.ends_with('>') {
        Span {
            start: span.start + 1,
            end: span.end - 1,
        }
    } else {
        span
    }
}

pub(crate) struct Collector<'a, 'policy> {
    policy: &'policy Extractor,
    message: Message,
    edits: Vec<SourceEdit<'a>>,
}

impl<'a, 'policy> Collector<'a, 'policy> {
    pub(crate) fn new(policy: &'policy Extractor) -> Self {
        Self {
            policy,
            message: Message::default(),
            edits: vec![],
        }
    }
}

impl<'a> markdown_extractor::Collector<'a> for Collector<'a, '_> {
    type Output = Message;
    type Scope = ();
    type Error = crate::Error;

    fn initial(&self) {}

    fn observe(
        &mut self,
        context: markdown_extractor::AnalysisContext<'a>,
        _: &(),
    ) -> crate::Result<()> {
        let (node, source) = (context.visit.node, context.source);

        if let Some(reference) = node.payload::<Reference>() {
            if reference.id.canonical().is_some() {
                self.edits
                    .push(SourceEdit::new(node.span(), reference.label.as_str()));
            }
        } else if let Some(embedding) = node.payload::<Embedding>()
            && let Some(target) = Target::from_embedding(embedding)
        {
            self.message.record(target);
            self.edits.push(SourceEdit::new(
                node.span(),
                labels::DEFAULT.for_kind(target.kind),
            ));
        } else if let Some(link) = node.payload::<Link>()
            && let Some(target) = self.policy.links.classify_link(link)
        {
            self.message.record(target);

            // Preserve authored labels and reference definitions in explicit Markdown.
            if link.form != LinkForm::Explicit {
                self.edits.push(SourceEdit::new(
                    link_span(node.span(), source),
                    labels::DEFAULT.for_kind(target.kind),
                ));
            }
        }

        Ok(())
    }

    fn finish(mut self, source: &'a str) -> crate::Result<Message> {
        self.message.source_text = crate::edits::apply(source, self.edits)?;
        Ok(self.message)
    }
}
