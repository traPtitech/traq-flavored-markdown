//! traQ editing policy over a parsed document. Identity lookup belongs to the caller.
mod candidates;
mod mentions;
mod protected;

use markdown_ast::{Document, SourceEdit, SourceText, Span};
use markdown_traq_contracts::{Embedding, Reference, ReferenceId, ReferenceKind};
use serde::Serialize;

pub(crate) use candidates::EmbeddingSpans;
pub use candidates::{ReferenceEmbeddingCandidate, ReferencePrefix, ReferenceTarget, candidates};
pub use mentions::MAX_PREFIXES_PER_TARGET;

/// A source snapshot with one byte range per unresolved marker.
#[derive(Debug, Clone, PartialEq)]
pub struct ReferenceEmbeddingPlan {
    source: String,
    targets: Vec<Span>,
}

pub fn plan(document: &Document) -> crate::Result<ReferenceEmbeddingPlan> {
    Ok(ReferenceEmbeddingPlan::new(
        document.source(),
        candidates::target_spans(document)?,
    ))
}

impl ReferenceEmbeddingPlan {
    pub(crate) fn new(source: &str, targets: Vec<Span>) -> Self {
        Self {
            source: source.to_owned(),
            targets,
        }
    }

    pub fn targets(&self) -> impl Iterator<Item = ReferenceTarget<'_>> {
        self.targets.iter().map(|span| ReferenceTarget {
            start: span.start,
            raw: &self.source[span.start..span.end],
        })
    }

    pub fn candidates(&self) -> impl Iterator<Item = ReferenceEmbeddingCandidate> + '_ {
        self.targets().flat_map(ReferenceTarget::candidates)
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

        let mut edits = Vec::new();
        let mut position = 0;

        for target in self.targets() {
            if target.start < position {
                continue;
            }

            for prefix in target.prefixes() {
                let Some((kind, id)) = prefix.kinds.iter().find_map(|&kind| {
                    let id = resolve(kind, &prefix.name)?;
                    (!id.is_empty()).then_some((kind, id))
                }) else {
                    continue;
                };

                let span = Span {
                    start: target.start,
                    end: target.start + prefix.raw.len(),
                };
                if ReferenceId::parse(&id).is_none() {
                    return Err(crate::Error::InvalidReferenceId { span });
                }

                let reference = EncodedReference {
                    kind,
                    raw: prefix.raw,
                    id,
                };
                let json = serde_json::to_string(&reference)
                    .map_err(|_| crate::Error::ReferenceEncoding { span })?;

                edits.push(SourceEdit::new(span, format!("!{json}")));
                position = span.end;
                break;
            }
        }

        SourceText::new(&self.source)
            .replace(&edits)
            .map_err(Into::into)
    }
}

/// Restore embedded references to their labels in the original Markdown.
pub fn unembed(document: &Document) -> crate::Result<String> {
    markdown_extractor::collect(document, UnembedCollector::default())
}

#[derive(Default)]
pub(crate) struct UnembedCollector<'a> {
    edits: Vec<SourceEdit<'a>>,
}

impl<'a> markdown_extractor::Collector<'a> for UnembedCollector<'a> {
    type Output = String;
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
            self.edits
                .push(SourceEdit::new(node.span(), reference.label.as_str()));
        } else if let Some(embedding) = node.payload::<Embedding>() {
            self.edits
                .push(SourceEdit::new(node.span(), embedding.label.as_str()));
        }

        Ok(())
    }

    fn finish(self, source: &'a str) -> crate::Result<String> {
        crate::edits::apply(source, self.edits)
    }
}
