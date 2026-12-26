use crate::{
    abi::{self, DocumentProjection, DocumentProjections, ProjectionOptions},
    binary::{self, ReplyDocument},
    grammar,
    limits::MAX_PROJECTION_JOBS,
};
use markdown_ast::Document;
use markdown_runtime_wire::{Error, ParseMode};
use serde::Serialize;
use std::{
    collections::{HashMap, HashSet},
    sync::{Arc, Weak},
};
use traq_markdown_grammar::CompiledRules;
use traq_markdown_processing::{
    extraction::{MessageExtraction, MessageExtractor},
    presets::traq::embedding::{self, ReferenceEmbeddingPlan},
    rendering::PlainTextRenderer,
};

#[derive(Serialize)]
#[serde(untagged)]
enum ProjectionResult {
    MessageExtraction(Box<MessageExtraction>),
    ReferenceEmbeddingPlan(ReferenceEmbeddingPlan),
    Text(String),
}

enum Consumer {
    Extract(MessageExtractor),
    PlainText(PlainTextRenderer),
    PlanReferenceEmbedding,
    UnembedReferences,
}

impl Consumer {
    fn prepare(job: &DocumentProjection) -> Result<Self, Error> {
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

    fn project(&self, document: &Document) -> Result<ProjectionResult, Error> {
        let result = match self {
            Self::Extract(extractor) => extractor
                .extract(document)
                .map(|value| ProjectionResult::MessageExtraction(Box::new(value))),
            Self::PlainText(renderer) => renderer.render(document).map(ProjectionResult::Text),
            Self::PlanReferenceEmbedding => {
                embedding::plan(document).map(ProjectionResult::ReferenceEmbeddingPlan)
            }
            Self::UnembedReferences => embedding::unembed(document).map(ProjectionResult::Text),
        };

        result.map_err(abi::processing_error)
    }
}

// One-shot requests can reuse recent consumers. Long-lived plans hold their own references.
const RECENT_CONSUMERS: usize = 8;

#[derive(Default)]
pub struct ProjectionConsumers {
    shared: HashMap<DocumentProjection, Weak<Consumer>>,
    recent: Vec<Arc<Consumer>>,
}

impl ProjectionConsumers {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn prepare(&mut self, options: ProjectionOptions) -> Result<ProjectionPlan, Error> {
        let document = match (options.ast, options.syntax) {
            (false, false) => DocumentOutput::Omit,
            (true, false) => DocumentOutput::Plain,
            (true, true) => DocumentOutput::WithSyntax,
            (false, true) => {
                let mut error = Error::request("syntax requires ast");
                error.path = Some("$.syntax".into());
                return Err(error);
            }
        };

        Ok(ProjectionPlan {
            document,
            processor: self.prepare_jobs(&options.jobs)?,
        })
    }

    fn prepare_jobs(
        &mut self,
        requests: &[DocumentProjection],
    ) -> Result<DocumentProcessor, Error> {
        self.shared
            .retain(|_, consumer| consumer.strong_count() > 0);

        let mut distinct = HashSet::new();
        let mut jobs = Vec::with_capacity(requests.len());

        for (index, job) in requests.iter().enumerate() {
            if distinct.insert(job) && distinct.len() > MAX_PROJECTION_JOBS {
                let mut error =
                    Error::limit("projection_jobs", MAX_PROJECTION_JOBS, Some(distinct.len()));
                error.path = Some(format!("$.jobs[{index}]").into());
                return Err(error);
            }

            let consumer = match self.shared.get(job).and_then(Weak::upgrade) {
                Some(consumer) => consumer,
                None => {
                    let consumer = Arc::new(Consumer::prepare(job).map_err(|mut error| {
                        error.path = Some(format!("$.jobs[{index}].options").into());
                        error
                    })?);

                    self.shared.insert(job.clone(), Arc::downgrade(&consumer));
                    consumer
                }
            };

            if let Some(index) = self
                .recent
                .iter()
                .position(|item| Arc::ptr_eq(item, &consumer))
            {
                self.recent[..=index].rotate_right(1);
            } else {
                self.recent.truncate(RECENT_CONSUMERS - 1);
                self.recent.insert(0, Arc::clone(&consumer));
            }

            jobs.push(consumer);
        }

        Ok(DocumentProcessor {
            jobs,
            consumer_count: distinct.len(),
        })
    }
}

pub struct ProjectionPlan {
    document: DocumentOutput,
    processor: DocumentProcessor,
}

pub struct DocumentProcessor {
    jobs: Vec<Arc<Consumer>>,
    consumer_count: usize,
}

enum DocumentOutput {
    Omit,
    Plain,
    WithSyntax,
}

impl ProjectionPlan {
    /// Repeated output slots share a single prepared consumer.
    pub fn consumer_count(&self) -> usize {
        self.processor.consumer_count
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
        let options = ProjectionOptions::decode(request)?;

        if options.ast || options.syntax {
            let mut error = Error::request("document processing returns only job results");
            error.path = Some(if options.ast { "$.ast" } else { "$.syntax" }.into());
            return Err(error);
        }

        ProjectionConsumers::new().prepare_jobs(&options.jobs)
    }

    pub fn process(&self, document: &Document) -> Result<Vec<u8>, Error> {
        self.encode(document, None)
    }

    fn encode(
        &self,
        document: &Document,
        frame: Option<ReplyDocument<'_>>,
    ) -> Result<Vec<u8>, Error> {
        let results = self.jobs.iter().map(|job| job.project(document));
        binary::encode_projections(frame, results)
    }
}

impl ProjectionOptions {
    pub fn decode(request: &str) -> Result<Self, Error> {
        serde_json::from_str(request).map_err(Error::request)
    }
}

impl DocumentProjections {
    pub fn decode(request: &str) -> Result<Self, Error> {
        serde_json::from_str(request).map_err(Error::request)
    }

    pub fn execute(
        self,
        grammar: &CompiledRules,
        mode: ParseMode,
        consumers: &mut ProjectionConsumers,
    ) -> Result<Vec<u8>, Error> {
        let options = ProjectionOptions {
            ast: self.ast,
            syntax: self.syntax,
            jobs: self.jobs,
        };

        consumers
            .prepare(options)?
            .execute(grammar, &self.source, mode)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use markdown_runtime_wire::ErrorCode;
    use serde_json::json;
    use traq_markdown_grammar::presets::traq::v1;
    use traq_markdown_processing::extraction::MessageExtractorOptions;

    fn options(jobs: serde_json::Value) -> ProjectionOptions {
        ProjectionOptions::decode(&json!({"ast": false, "jobs": jobs}).to_string()).unwrap()
    }

    #[test]
    fn prepared_outputs_survive_the_cache_and_accept_new_sources_and_modes() {
        let request = r#"{
            "ast": true,
            "syntax": true,
            "jobs": [{"kind":"plainText","options":{}}, {"kind":"unembedReferences"}]
        }"#;
        let plan = ProjectionConsumers::new()
            .prepare(ProjectionOptions::decode(request).unwrap())
            .unwrap();
        let grammar = v1::grammar();

        for (mode, source, text) in [
            (ParseMode::Document, "**first**", "first"),
            (ParseMode::Inline, "**次**", "次"),
        ] {
            let parsed = grammar::parse_with_syntax(grammar, source, mode).unwrap();
            let expected = binary::encode_projections(
                Some(ReplyDocument::WithSyntax(&parsed)),
                [Ok(text), Ok(source)],
            )
            .unwrap();
            assert_eq!(plan.execute(grammar, source, mode).unwrap(), expected);
        }
    }

    #[test]
    fn repeated_slots_and_live_plans_share_prepared_consumers() {
        let mut consumers = ProjectionConsumers::new();
        let request = || {
            options(json!([
                {"kind":"plainText","options":{}},
                {"kind":"unembedReferences"},
                {"kind":"plainText","options":{"whitespace":"collapse"}}
            ]))
        };
        let first = consumers.prepare(request()).unwrap();

        assert_eq!(first.consumer_count(), 2);
        assert!(Arc::ptr_eq(
            &first.processor.jobs[0],
            &first.processor.jobs[2]
        ));

        for index in 0..RECENT_CONSUMERS {
            let job = json!({"kind":"plainText","options":{"origin":format!("https://site{index}.example")}});
            consumers.prepare(options(json!([job]))).unwrap();
        }

        let next = consumers.prepare(request()).unwrap();
        assert!(Arc::ptr_eq(
            &first.processor.jobs[0],
            &next.processor.jobs[0]
        ));

        let output = first
            .execute(v1::grammar(), "**first**", ParseMode::Inline)
            .unwrap();
        let expected =
            binary::encode_projections(None, [Ok("first"), Ok("**first**"), Ok("first")]).unwrap();
        assert_eq!(output, expected);
    }

    #[test]
    fn invalid_options_fail_before_parsing_and_preserve_other_plans() {
        let mut consumers = ProjectionConsumers::new();
        let valid = options(json!([{"kind":"extract","options":{}}]));
        let plan = consumers.prepare(valid).unwrap();
        let invalid = options(json!([
            {"kind":"extract","options":{}},
            {"kind":"plainText","options":{"origin":"x".repeat(2049)}}
        ]));

        let Err(error) = consumers.prepare(invalid) else {
            panic!("oversized origin accepted");
        };
        assert!(matches!(error.code, ErrorCode::ResourceLimit));
        assert_eq!(error.resource.as_deref(), Some("origin_bytes"));
        assert_eq!(error.limit, Some(2048));
        assert_eq!(error.actual, Some(2049));
        assert_eq!(error.path.as_deref(), Some("$.jobs[1].options"));

        let invalid =
            ProjectionOptions::decode(r#"{"ast":false,"syntax":true,"jobs":[]}"#).unwrap();
        let Err(error) = consumers.prepare(invalid) else {
            panic!("syntax without document accepted");
        };
        assert_eq!(error.path.as_deref(), Some("$.syntax"));

        let request = r#"{"source":"hello","ast":false,"jobs":[{"kind":"extract","options":{}}]}"#;
        assert!(ProjectionOptions::decode(request).is_err());
        let one_shot = DocumentProjections::decode(request)
            .unwrap()
            .execute(v1::grammar(), ParseMode::Document, &mut consumers)
            .unwrap();
        assert_eq!(
            plan.execute(v1::grammar(), "hello", ParseMode::Document)
                .unwrap(),
            one_shot
        );
    }

    #[test]
    fn job_limit_counts_distinct_settings_including_stateless_jobs() {
        let mut consumers = ProjectionConsumers::new();
        let mut jobs = vec![DocumentProjection::PlanReferenceEmbedding; MAX_PROJECTION_JOBS];
        jobs.push(DocumentProjection::UnembedReferences);
        jobs.extend((0..MAX_PROJECTION_JOBS - 2).map(|index| {
            DocumentProjection::Extract(MessageExtractorOptions {
                origin: index.to_string(),
            })
        }));
        let options = |jobs| ProjectionOptions {
            ast: false,
            syntax: false,
            jobs,
        };
        let plan = consumers.prepare(options(jobs.clone())).unwrap();

        assert_eq!(plan.consumer_count(), MAX_PROJECTION_JOBS);
        assert_eq!(plan.processor.jobs.len(), jobs.len());

        jobs.push(DocumentProjection::PlainText(Default::default()));
        let Err(error) = consumers.prepare(options(jobs)) else {
            panic!("an extra distinct job was accepted");
        };
        assert!(matches!(error.code, ErrorCode::ResourceLimit));
        assert_eq!(error.resource.as_deref(), Some("projection_jobs"));
        assert_eq!(error.limit, Some(MAX_PROJECTION_JOBS as u32));
        assert_eq!(error.actual, Some(MAX_PROJECTION_JOBS as u32 + 1));
        assert_eq!(
            error.path.as_deref().unwrap(),
            format!("$.jobs[{}]", plan.processor.jobs.len())
        );
    }
}
