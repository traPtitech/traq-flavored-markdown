use crate::{
    ReferenceEmbeddingPlan,
    abi::{self, DocumentProjection},
};
use markdown_ast::Document;
use markdown_runtime_wire::Error;
use serde::Serialize;
use traq_markdown_processing::{
    embedding,
    extraction::{MessageExtraction, MessageExtractor},
    rendering::PlainTextRenderer,
};

#[derive(Serialize)]
#[serde(untagged)]
pub(super) enum ProjectionResult {
    MessageExtraction(Box<MessageExtraction>),
    ReferenceEmbeddingPlan(ReferenceEmbeddingPlan),
    Text(String),
}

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

    pub(super) fn project(&self, document: &Document) -> Result<ProjectionResult, Error> {
        let result = match self {
            Self::Extract(extractor) => extractor
                .extract(document)
                .map(|value| ProjectionResult::MessageExtraction(Box::new(value))),
            Self::PlainText(renderer) => renderer.render(document).map(ProjectionResult::Text),
            Self::PlanReferenceEmbedding => ReferenceEmbeddingPlan::project(document)
                .map(ProjectionResult::ReferenceEmbeddingPlan),
            Self::UnembedReferences => embedding::unembed(document).map(ProjectionResult::Text),
        };

        result.map_err(abi::processing_error)
    }
}
