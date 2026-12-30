use crate::{
    abi::{self, DocumentProjection},
    limits::MAX_DISTINCT_PROJECTION_JOBS,
};
use markdown_runtime_wire::Error;
use std::collections::HashMap;

/// Distinct normalized requests with their original positions for diagnostics.
pub(super) struct Jobs<'a> {
    pub distinct: Vec<(usize, &'a DocumentProjection)>,
    pub consumer_index_by_request: Vec<usize>,
}

impl<'a> Jobs<'a> {
    pub fn validate(requests: &'a mut [DocumentProjection]) -> Result<Self, Error> {
        let mut indices = HashMap::new();
        let mut distinct = Vec::new();
        let mut consumer_index_by_request = Vec::with_capacity(requests.len());

        for (index, request) in requests.iter_mut().enumerate() {
            // Check limits on every original request, even when normalized keys coincide.
            request
                .canonicalize()
                .map_err(|error| option_error(index, error))?;

            let job = &*request;
            if let Some(&slot) = indices.get(job) {
                consumer_index_by_request.push(slot);
                continue;
            }

            let slot = distinct.len();
            if slot == MAX_DISTINCT_PROJECTION_JOBS {
                let mut error = Error::limit(
                    "projection_jobs",
                    MAX_DISTINCT_PROJECTION_JOBS,
                    Some(slot + 1),
                );
                error.path = Some(format!("$.jobs[{index}]").into());
                return Err(error);
            }

            indices.insert(job, slot);
            distinct.push((index, job));
            consumer_index_by_request.push(slot);
        }

        Ok(Self {
            distinct,
            consumer_index_by_request,
        })
    }
}

impl DocumentProjection {
    fn canonicalize(&mut self) -> Result<(), Error> {
        match self {
            Self::PlainText(options) => options.canonicalize(),
            Self::Extract(options) => options.canonicalize(),
            Self::PlanReferenceEmbedding | Self::UnembedReferences => Ok(()),
        }
        .map_err(abi::processing_error)
    }
}

pub(super) fn option_error(index: usize, mut error: Error) -> Error {
    error.path = Some(format!("$.jobs[{index}].options").into());
    error
}
