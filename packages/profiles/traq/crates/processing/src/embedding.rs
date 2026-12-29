//! traQ editing policy over a parsed document. Identity lookup belongs to the caller.
mod candidates;
mod mentions;
mod protected;

use markdown_ast::{Document, SourceEdit, SourceText, Span};
use markdown_traq_contracts::{Embedding, Reference, ReferenceId, ReferenceKind};
use serde::Serialize;

pub use candidates::{ReferenceEmbeddingCandidate, candidates};

/// An independent snapshot of the source and its ordered lookup attempts.
#[derive(Debug, Clone, PartialEq)]
pub struct ReferenceEmbeddingPlan {
    source: String,
    candidates: Vec<ReferenceEmbeddingCandidate>,
}

pub fn plan(document: &Document) -> crate::Result<ReferenceEmbeddingPlan> {
    Ok(ReferenceEmbeddingPlan {
        candidates: candidates(document)?,
        source: document.source().to_owned(),
    })
}

impl ReferenceEmbeddingPlan {
    pub fn candidates(&self) -> &[ReferenceEmbeddingCandidate] {
        &self.candidates
    }

    /// Return a UUID, or None or an empty string to try the next candidate.
    /// An invalid nonempty ID aborts resolution before any shorter match.
    pub fn apply(
        &self,
        mut resolve: impl FnMut(ReferenceKind, &str) -> Option<String>,
    ) -> crate::Result<String> {
        #[derive(Serialize)]
        struct EncodedReference<'a> {
            #[serde(rename = "type")]
            kind: ReferenceKind,
            raw: &'a str,
            id: String,
        }

        let mut replacements = Vec::new();
        let mut position = 0;

        for candidate in &self.candidates {
            let span = candidate.span;
            if span.start < position {
                continue;
            }

            let Some(id) = resolve(candidate.kind, &candidate.name).filter(|id| !id.is_empty())
            else {
                continue;
            };

            if ReferenceId::parse(&id).is_none() {
                return Err(crate::Error::InvalidReferenceId { span });
            }

            let reference = EncodedReference {
                kind: candidate.kind,
                raw: &candidate.raw,
                id,
            };
            let json = serde_json::to_string(&reference)
                .map_err(|_| crate::Error::InvalidEdit { span })?;

            replacements.push((span, format!("!{json}")));
            position = span.end;
        }

        let edits: Vec<_> = replacements
            .iter()
            .map(|(span, text)| SourceEdit { span: *span, text })
            .collect();

        SourceText::new(&self.source)
            .replace(&edits)
            .map_err(Into::into)
    }
}

/// Restore embedded references to their labels in the original Markdown.
pub fn unembed(document: &Document) -> crate::Result<String> {
    let mut collector = UnembedCollector::default();
    markdown_extractor::collect(document, &mut collector)?;

    crate::edits::apply(document.source(), collector.edits)
}

#[derive(Default)]
struct UnembedCollector<'a> {
    edits: Vec<(Span, &'a str)>,
}

impl<'a> markdown_extractor::Collector<'a> for UnembedCollector<'a> {
    type Scope = ();
    type Error = crate::Error;

    fn initial(&self) {}

    fn observe(
        &mut self,
        context: markdown_extractor::AnalysisContext<'a>,
        _: &(),
    ) -> crate::Result<()> {
        let node = context.visit.node;
        if let Some(reference) = node.payload::<Reference>() {
            self.edits.push((node.span(), reference.label.as_str()));
        } else if let Some(embedding) = node.payload::<Embedding>() {
            self.edits.push((node.span(), embedding.label.as_str()));
        }

        Ok(())
    }
}
