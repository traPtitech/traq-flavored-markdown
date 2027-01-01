use super::input::ProjectionInput;
use crate::abi::{self, DocumentProjection, ProjectionResult};
use markdown_runtime_wire::Error;
use traq_markdown_processing::{extraction::MessageExtractor, rendering::PlainTextRenderer};

pub(super) enum Consumer {
    Extract(MessageExtractor),
    PlainText(PlainTextRenderer),
    PlanReferenceEmbedding,
    UnembedReferences,
}

impl Consumer {
    pub(super) fn prepare(job: &DocumentProjection) -> Result<Self, Error> {
        match job {
            DocumentProjection::Extract(options) => MessageExtractor::new(options.clone())
                .map(Self::Extract)
                .map_err(abi::processing_error),
            DocumentProjection::PlainText(options) => PlainTextRenderer::new(options.clone())
                .map(Self::PlainText)
                .map_err(abi::processing_error),
            DocumentProjection::PlanReferenceEmbedding => Ok(Self::PlanReferenceEmbedding),
            DocumentProjection::UnembedReferences => Ok(Self::UnembedReferences),
        }
    }

    pub(super) fn project(
        &self,
        input: &mut ProjectionInput<'_>,
    ) -> Result<ProjectionResult, Error> {
        let result = match self {
            Self::Extract(extractor) => input
                .extract(extractor)
                .map(|value| ProjectionResult::Extract(Box::new(value))),
            Self::PlainText(renderer) => renderer
                .render(input.document)
                .map(ProjectionResult::PlainText),
            Self::PlanReferenceEmbedding => input
                .embedding_plan()
                .map(|plan| ProjectionResult::PlanReferenceEmbedding(plan.into())),
            Self::UnembedReferences => input.unembed().map(ProjectionResult::UnembedReferences),
        };

        result.map_err(abi::processing_error)
    }
}
