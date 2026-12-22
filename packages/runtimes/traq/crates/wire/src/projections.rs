use crate::{
    abi::{self, DocumentProjection, DocumentProjections},
    binary::{self, ReplyDocument},
    grammar,
    reply::Output,
};
use markdown_ast::Document;
use markdown_runtime_wire::{Error, ParseMode};
use serde::Serialize;
use traq_markdown_grammar::{Grammar, ParsedSyntax};
use traq_markdown_processing::{
    Result as ProcessingResult,
    extraction::{MessageExtraction, MessageExtractor, MessageExtractorOptions},
    presets::traq::embedding::{self, ReferenceEmbeddingPlan},
    rendering::{PlainTextRenderer, PlainTextRendererOptions},
};

#[derive(Serialize)]
#[serde(untagged)]
enum ProjectionResult {
    MessageExtraction(Box<MessageExtraction>),
    ReferenceEmbeddingPlan(ReferenceEmbeddingPlan),
    Text(String),
}

pub struct ProjectionConsumers {
    extractors: ConsumerCache<MessageExtractorOptions, MessageExtractor>,
    renderers: ConsumerCache<PlainTextRendererOptions, PlainTextRenderer>,
}

impl Default for ProjectionConsumers {
    fn default() -> Self {
        Self::new()
    }
}

impl ProjectionConsumers {
    pub const fn new() -> Self {
        Self {
            extractors: ConsumerCache::new(),
            renderers: ConsumerCache::new(),
        }
    }

    fn project(
        &mut self,
        job: DocumentProjection,
        document: &Document,
    ) -> Result<ProjectionResult, Error> {
        let result = match job {
            DocumentProjection::Extract(options) => self
                .extractors
                .get_or_prepare(options, MessageExtractor::new)
                .and_then(|extractor| extractor.extract(document))
                .map(|value| ProjectionResult::MessageExtraction(Box::new(value))),
            DocumentProjection::PlainText(options) => self
                .renderers
                .get_or_prepare(options, PlainTextRenderer::new)
                .and_then(|renderer| renderer.render(document))
                .map(ProjectionResult::Text),
            DocumentProjection::PlanReferenceEmbedding => {
                embedding::plan(document).map(ProjectionResult::ReferenceEmbeddingPlan)
            }
            DocumentProjection::UnembedReferences => {
                embedding::unembed(document).map(ProjectionResult::Text)
            }
        };

        result.map_err(abi::processing_error)
    }
}

// Each parser instance can see many configurations over its lifetime.
const CACHED_OPTIONS_PER_CONSUMER: usize = 4;

struct ConsumerCache<Options, Consumer> {
    entries: Vec<(Options, Consumer)>,
}

impl<Options: Clone + Eq, Consumer> ConsumerCache<Options, Consumer> {
    const fn new() -> Self {
        Self {
            entries: Vec::new(),
        }
    }

    fn get_or_prepare(
        &mut self,
        options: Options,
        prepare: impl FnOnce(Options) -> ProcessingResult<Consumer>,
    ) -> ProcessingResult<&Consumer> {
        let index = self.entries.iter().position(|(key, _)| key == &options);
        let index = match index {
            Some(index) => index,
            None => {
                let consumer = prepare(options.clone())?;

                if self.entries.len() == CACHED_OPTIONS_PER_CONSUMER {
                    self.entries.pop();
                }

                self.entries.push((options, consumer));
                self.entries.len() - 1
            }
        };

        self.entries[..=index].rotate_right(1);

        Ok(&self.entries[0].1)
    }
}

pub struct PreparedProjections {
    input: ProjectionInput,
    jobs: Vec<DocumentProjection>,
}

enum ProjectionInput {
    Plain { document: Document, ast: bool },
    WithSyntax(ParsedSyntax),
}

impl DocumentProjections {
    pub fn decode(request: &str) -> Result<Self, Error> {
        serde_json::from_str(request).map_err(Error::request)
    }

    pub fn prepare(self, grammar: &Grammar, mode: ParseMode) -> Result<PreparedProjections, Error> {
        let input = if self.syntax {
            if !self.ast {
                let mut error = Error::request("syntax requires ast");
                error.path = Some("$.syntax".into());
                return Err(error);
            }

            ProjectionInput::WithSyntax(grammar::parse_with_syntax(grammar, &self.source, mode)?)
        } else {
            ProjectionInput::Plain {
                document: grammar::parse(grammar, &self.source, mode)?,
                ast: self.ast,
            }
        };

        Ok(PreparedProjections {
            input,
            jobs: self.jobs,
        })
    }
}

impl Output {
    pub fn reply_projections(
        &mut self,
        result: Result<PreparedProjections, Error>,
        consumers: &mut ProjectionConsumers,
    ) {
        self.binary(result.and_then(|request| request.encode(consumers)));
    }
}

impl PreparedProjections {
    fn encode(self, consumers: &mut ProjectionConsumers) -> Result<Vec<u8>, Error> {
        let (document, frame) = match &self.input {
            ProjectionInput::Plain { document, ast } => {
                (document, ast.then_some(ReplyDocument::Plain(document)))
            }
            ProjectionInput::WithSyntax(parsed) => {
                (parsed.document(), Some(ReplyDocument::WithSyntax(parsed)))
            }
        };
        let results = self
            .jobs
            .into_iter()
            .map(|job| consumers.project(job, document));

        binary::encode_projections(frame, results)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reuses_recent_consumers_and_evicts_only_after_successful_preparation() {
        let mut cache = ConsumerCache::new();

        for key in 0..CACHED_OPTIONS_PER_CONSUMER {
            assert_eq!(*cache.get_or_prepare(key, Ok).unwrap(), key);
        }

        let rebuild = |key| Ok(key + 100);
        assert_eq!(*cache.get_or_prepare(0, rebuild).unwrap(), 0);

        let new_key = CACHED_OPTIONS_PER_CONSUMER;
        let failed = cache.get_or_prepare(new_key, |_| {
            Err(traq_markdown_processing::Error::ResourceLimit {
                resource: "origin_bytes",
                limit: 2048,
            })
        });

        assert!(failed.is_err());
        assert_eq!(cache.entries.len(), CACHED_OPTIONS_PER_CONSUMER);

        assert_eq!(*cache.get_or_prepare(new_key, Ok).unwrap(), new_key);
        assert_eq!(*cache.get_or_prepare(0, rebuild).unwrap(), 0);
        assert_eq!(*cache.get_or_prepare(1, rebuild).unwrap(), 101);
    }
}
