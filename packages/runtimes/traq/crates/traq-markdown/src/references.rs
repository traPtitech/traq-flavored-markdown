use crate::{Document, ProcessingError, SourceEdit, SourceText};
use markdown_traq_contracts::ReferenceKind;
use serde::Serialize;
use traq_markdown_processing::presets::traq::embedding;

pub use embedding::{ReferenceEmbeddingCandidate, unembed as unembed_references};

/// Lookup attempts tied to the parsed Markdown. Each successful lookup consumes its range.
#[derive(Debug, PartialEq)]
pub struct ReferenceEmbeddingPlan<'a> {
    source: SourceText<'a>,
    candidates: Vec<ReferenceEmbeddingCandidate>,
}

pub fn plan_reference_embedding(
    document: &Document,
) -> Result<ReferenceEmbeddingPlan<'_>, ProcessingError> {
    Ok(ReferenceEmbeddingPlan {
        source: SourceText::new(document.source()),
        candidates: embedding::plan(document)?.candidates,
    })
}

impl ReferenceEmbeddingPlan<'_> {
    pub fn candidates(&self) -> &[ReferenceEmbeddingCandidate] {
        &self.candidates
    }

    /// Return the resolved ID or None to try the next candidate.
    pub fn apply(
        &self,
        mut resolve: impl FnMut(ReferenceKind, &str) -> Option<String>,
    ) -> Result<String, ProcessingError> {
        #[derive(Serialize)]
        struct Reference<'a> {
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

            let reference = Reference {
                kind: candidate.kind,
                raw: &candidate.raw,
                id,
            };
            let json = serde_json::to_string(&reference)
                .map_err(|_| ProcessingError::InvalidEdit { span })?;

            replacements.push((span, format!("!{json}")));
            position = span.end;
        }

        let edits: Vec<_> = replacements
            .iter()
            .map(|(span, text)| SourceEdit { span: *span, text })
            .collect();

        self.source.replace(&edits).map_err(Into::into)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolving_one_candidate_keeps_the_original_source_and_consumes_its_range() {
        let parser = crate::v1::parser();
        let source = "😀 @alice ";
        let document = parser.parse_inline(source).unwrap();
        let plan = plan_reference_embedding(&document).unwrap();
        let mut attempts = Vec::new();

        assert_eq!(plan.apply(|_, _| None).unwrap(), source);

        let embedded = plan
            .apply(|kind, name| {
                assert_eq!(name, "alice");
                attempts.push(kind);
                Some("00000000-0000-0000-0000-000000000001".into())
            })
            .unwrap();

        assert_eq!(attempts, [ReferenceKind::User]);
        assert!(embedded.starts_with("😀 !{"));
        assert_eq!(
            unembed_references(&parser.parse_inline(&embedded).unwrap()).unwrap(),
            source
        );
    }
}
