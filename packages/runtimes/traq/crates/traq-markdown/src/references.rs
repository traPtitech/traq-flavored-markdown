use crate::{Document, ProcessingError, SourceEdit, SourceText};
use markdown_runtime::output::{Error, Evaluation, Output, Preparation, PreparedOutput};
use markdown_traq_contracts::ReferenceKind;
use serde::Serialize;
use traq_markdown_processing::presets::traq::embedding;

pub use embedding::{ReferenceEmbeddingCandidate, unembed as unembed_references};

pub fn embedding_plan() -> impl Output<Value = ReferenceEmbeddingPlan> + Clone {
    ReferenceOutput(plan_reference_embedding)
}

pub fn unembedded_source() -> impl Output<Value = String> + Clone {
    ReferenceOutput(unembed_references)
}

#[derive(Clone)]
struct ReferenceOutput<T>(fn(&Document) -> Result<T, ProcessingError>);

impl<T> Output for ReferenceOutput<T> {
    type Value = T;
    type Prepared = Self;

    fn prepare(self, _: &mut Preparation) -> Result<Self, Error> {
        Ok(self)
    }
}

impl<T> PreparedOutput for ReferenceOutput<T> {
    type Value = T;

    fn evaluate(&self, evaluation: &mut Evaluation) -> Result<T, Error> {
        (self.0)(evaluation.document()).map_err(Error::output)
    }
}

/// An independent snapshot of the source and its ordered lookup attempts.
#[derive(Debug, Clone, PartialEq)]
pub struct ReferenceEmbeddingPlan {
    source: String,
    candidates: Vec<ReferenceEmbeddingCandidate>,
}

pub fn plan_reference_embedding(
    document: &Document,
) -> Result<ReferenceEmbeddingPlan, ProcessingError> {
    Ok(ReferenceEmbeddingPlan {
        source: document.source().to_owned(),
        candidates: embedding::plan(document)?.candidates,
    })
}

impl ReferenceEmbeddingPlan {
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

        SourceText::new(&self.source)
            .replace(&edits)
            .map_err(Into::into)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolving_one_candidate_keeps_the_original_source_and_consumes_its_range() {
        let parser = traq_markdown_grammar::presets::traq::v1::parser();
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
