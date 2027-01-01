mod consumer;
mod input;
mod jobs;
#[cfg(test)]
mod tests;

use crate::{
    abi::{DocumentOutput, DocumentProjection, ParserOptions, ProcessorOptions},
    binary::REPLIES,
    grammar,
};
use consumer::Consumer;
use input::Analysis;
use jobs::{Jobs, option_error};
use markdown_ast::Document;
use markdown_runtime_wire::binary::ReplyDocument;
use markdown_runtime_wire::{Error, ParseMode};
use std::{
    collections::HashMap,
    sync::{Arc, Weak},
};
use traq_markdown_grammar::CompiledRules;

#[derive(Default)]
pub struct ProjectionConsumers {
    shared: HashMap<DocumentProjection, Weak<Consumer>>,
}

impl ProjectionConsumers {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn prepare(&mut self, options: ParserOptions) -> Result<ProjectionPlan, Error> {
        Ok(ProjectionPlan {
            document: options.document,
            processor: self.prepare_jobs(options.jobs)?,
        })
    }

    fn prepare_jobs(
        &mut self,
        mut requests: Vec<DocumentProjection>,
    ) -> Result<DocumentProcessor, Error> {
        let Jobs {
            distinct,
            consumer_index_by_request,
        } = Jobs::validate(&mut requests)?;
        self.shared
            .retain(|_, consumer| consumer.strong_count() > 0);
        let analysis = Analysis::for_jobs(distinct.iter().map(|(_, job)| *job));
        let mut consumers = Vec::with_capacity(distinct.len());

        for (index, job) in distinct {
            let consumer = match self.shared.get(job).and_then(Weak::upgrade) {
                Some(consumer) => consumer,
                None => {
                    let consumer = Arc::new(
                        Consumer::prepare(job).map_err(|error| option_error(index, error))?,
                    );
                    self.shared.insert(job.clone(), Arc::downgrade(&consumer));
                    consumer
                }
            };

            consumers.push(consumer);
        }

        Ok(DocumentProcessor {
            analysis,
            consumers,
            consumer_index_by_request,
        })
    }
}

pub struct ProjectionPlan {
    document: DocumentOutput,
    processor: DocumentProcessor,
}

pub struct DocumentProcessor {
    analysis: Analysis,
    consumers: Vec<Arc<Consumer>>,
    // Consumer indices in request order, assigned at first occurrence.
    consumer_index_by_request: Vec<usize>,
}

impl ProjectionPlan {
    /// Repeated outputs share a single prepared consumer.
    pub fn consumer_count(&self) -> usize {
        self.processor.consumers.len()
    }

    pub fn execute(
        &self,
        grammar: &CompiledRules,
        source: &str,
        mode: ParseMode,
    ) -> Result<Vec<u8>, Error> {
        match self.document {
            DocumentOutput::WithSyntax => {
                let parsed = grammar::parse_with_syntax(grammar, source, mode)?;
                self.processor
                    .encode(parsed.document(), Some(ReplyDocument::WithSyntax(&parsed)))
            }
            DocumentOutput::Omit | DocumentOutput::Plain => {
                let document = grammar::parse(grammar, source, mode)?;
                let frame = matches!(self.document, DocumentOutput::Plain)
                    .then_some(ReplyDocument::Plain(&document));

                self.processor.encode(&document, frame)
            }
        }
    }
}

impl DocumentProcessor {
    pub fn prepare(request: &str) -> Result<Self, Error> {
        let options: ProcessorOptions = serde_json::from_str(request).map_err(Error::request)?;
        ProjectionConsumers::new().prepare_jobs(options.jobs)
    }

    pub fn process(&self, document: &Document) -> Result<Vec<u8>, Error> {
        self.encode(document, None)
    }

    fn encode(
        &self,
        document: &Document,
        frame: Option<ReplyDocument<'_>>,
    ) -> Result<Vec<u8>, Error> {
        let mut input = self.analysis.prepare(document)?;

        if self.consumer_index_by_request.len() == self.consumers.len() {
            let results = self.consumers.iter().map(|job| job.project(&mut input));
            return REPLIES.encode_projections(frame, results);
        }

        REPLIES.encode_repeated(frame, &self.consumer_index_by_request, |slot| {
            self.consumers[slot].project(&mut input)
        })
    }
}

impl ParserOptions {
    pub fn decode(request: &str) -> Result<Self, Error> {
        serde_json::from_str(request).map_err(Error::request)
    }
}
