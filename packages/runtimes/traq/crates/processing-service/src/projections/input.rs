use crate::abi::{self, DocumentProjection};
use markdown_ast::Document;
use markdown_runtime_wire::Error;
use traq_markdown_processing::{
    ReferenceIndex,
    embedding::{self, ReferenceEmbeddingPlan},
    extraction::{MessageExtraction, MessageExtractor},
};

/// Only distinct consumers count. Duplicate requests already share encoded bytes.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum Analysis {
    Direct,
    Indexed,
    IndexedWithPlan,
}

impl Analysis {
    pub(super) fn for_jobs<'a>(jobs: impl Iterator<Item = &'a DocumentProjection>) -> Self {
        let mut reference_jobs = 0;
        let mut needs_plan = false;

        for job in jobs {
            match job {
                DocumentProjection::PlainText(_) => {}
                DocumentProjection::PlanReferenceEmbedding => needs_plan = true,
                DocumentProjection::Extract(_) | DocumentProjection::UnembedReferences => {
                    reference_jobs += 1
                }
            }
        }

        match (reference_jobs, needs_plan) {
            (0, _) | (1, false) => Self::Direct,
            (_, true) => Self::IndexedWithPlan,
            _ => Self::Indexed,
        }
    }

    pub(super) fn prepare(self, document: &Document) -> Result<ProjectionInput<'_>, Error> {
        let mut input = ProjectionInput::new(document);

        match self {
            Self::Direct => {}
            Self::Indexed => {
                input.index = Some(ReferenceIndex::new(document).map_err(abi::processing_error)?);
            }
            Self::IndexedWithPlan => {
                let (index, plan) =
                    ReferenceIndex::with_embedding_plan(document).map_err(abi::processing_error)?;
                input.index = Some(index);
                input.plan = Some(plan);
            }
        }

        Ok(input)
    }
}

pub(super) struct ProjectionInput<'a> {
    pub(super) document: &'a Document,
    index: Option<ReferenceIndex<'a>>,
    plan: Option<ReferenceEmbeddingPlan>,
}

impl<'a> ProjectionInput<'a> {
    pub(super) fn new(document: &'a Document) -> Self {
        Self {
            document,
            index: None,
            plan: None,
        }
    }

    pub(super) fn extract(
        &self,
        extractor: &MessageExtractor,
    ) -> traq_markdown_processing::Result<MessageExtraction> {
        match &self.index {
            Some(index) => index.extract(extractor),
            None => extractor.extract(self.document),
        }
    }

    pub(super) fn unembed(&self) -> traq_markdown_processing::Result<String> {
        match &self.index {
            Some(index) => index.unembed(),
            None => embedding::unembed(self.document),
        }
    }

    pub(super) fn embedding_plan(
        &mut self,
    ) -> traq_markdown_processing::Result<ReferenceEmbeddingPlan> {
        // Repeated slots reuse the serialized result of this first request.
        match self.plan.take() {
            Some(plan) => Ok(plan),
            None => embedding::plan(self.document),
        }
    }
}
