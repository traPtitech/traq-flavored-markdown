//! Hosts retain the source and resolve these ordered lookup attempts locally.
#[cfg(feature = "runtime")]
use traq_markdown_processing::{Error, Result, embedding};

#[derive(serde::Serialize)]
#[cfg_attr(feature = "contracts", derive(schemars::JsonSchema))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ReferenceEmbeddingPlan {
    /// Ordered lookup attempts. A successful attempt consumes its source range.
    candidates: Vec<ReferenceEmbeddingCandidate>,
}

#[derive(serde::Serialize)]
#[cfg_attr(feature = "contracts", derive(schemars::JsonSchema))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ReferenceEmbeddingCandidate {
    start: u32,
    end: u32,
    raw: String,
    name: String,
    kind: markdown_traq_contracts::ReferenceKind,
}

#[cfg(feature = "runtime")]
impl ReferenceEmbeddingPlan {
    pub(crate) fn project(document: &markdown_ast::Document) -> Result<Self> {
        let candidates = embedding::candidates(document)?
            .into_iter()
            .map(|candidate| {
                let span =
                    markdown_runtime_wire::wire_span(candidate.span).ok_or(Error::InvalidEdit {
                        span: candidate.span,
                    })?;

                Ok(ReferenceEmbeddingCandidate {
                    start: span.start,
                    end: span.end,
                    raw: candidate.raw,
                    name: candidate.name,
                    kind: candidate.kind,
                })
            })
            .collect::<Result<_>>()?;

        Ok(Self { candidates })
    }
}
