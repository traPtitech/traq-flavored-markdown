use crate::{
    ReferenceEmbeddingPlan,
    abi::{self, DocumentOutput, DocumentProjection, ParserOptions, ProcessorOptions},
    binary::REPLIES,
    grammar,
    limits::MAX_PROJECTION_JOBS,
};
use markdown_ast::Document;
use markdown_runtime_wire::binary::ReplyDocument;
use markdown_runtime_wire::{Error, ParseMode};
use serde::Serialize;
use std::{
    collections::HashMap,
    sync::{Arc, Weak},
};
use traq_markdown_grammar::CompiledRules;
use traq_markdown_processing::{
    embedding,
    extraction::{MessageExtraction, MessageExtractor},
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
            Self::PlanReferenceEmbedding => ReferenceEmbeddingPlan::project(document)
                .map(ProjectionResult::ReferenceEmbeddingPlan),
            Self::UnembedReferences => embedding::unembed(document).map(ProjectionResult::Text),
        };

        result.map_err(abi::processing_error)
    }
}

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
        self.shared
            .retain(|_, consumer| consumer.strong_count() > 0);

        let mut distinct = HashMap::new();
        let mut consumers = Vec::new();
        let mut slots = Vec::with_capacity(requests.len());

        for (index, request) in requests.iter_mut().enumerate() {
            let option_error = |mut error: Error| {
                error.path = Some(format!("$.jobs[{index}].options").into());
                error
            };

            match request {
                DocumentProjection::PlainText(options) => options.canonicalize(),
                DocumentProjection::Extract(options) => options.canonicalize(),
                DocumentProjection::PlanReferenceEmbedding
                | DocumentProjection::UnembedReferences => Ok(()),
            }
            .map_err(abi::processing_error)
            .map_err(option_error)?;

            let job = &*request;
            if let Some(&slot) = distinct.get(job) {
                slots.push(slot);
                continue;
            }

            if consumers.len() == MAX_PROJECTION_JOBS {
                let mut error = Error::limit(
                    "projection_jobs",
                    MAX_PROJECTION_JOBS,
                    Some(consumers.len() + 1),
                );
                error.path = Some(format!("$.jobs[{index}]").into());
                return Err(error);
            }

            let consumer = match self.shared.get(job).and_then(Weak::upgrade) {
                Some(consumer) => consumer,
                None => {
                    let consumer = Arc::new(Consumer::prepare(job).map_err(option_error)?);

                    self.shared.insert(job.clone(), Arc::downgrade(&consumer));
                    consumer
                }
            };

            let slot = consumers.len();
            consumers.push(consumer);
            distinct.insert(job, slot);
            slots.push(slot);
        }

        Ok(DocumentProcessor { consumers, slots })
    }
}

pub struct ProjectionPlan {
    document: DocumentOutput,
    processor: DocumentProcessor,
}

pub struct DocumentProcessor {
    consumers: Vec<Arc<Consumer>>,
    // Consumer indices in request order, assigned at first occurrence.
    slots: Vec<usize>,
}

impl ProjectionPlan {
    /// Repeated output slots share a single prepared consumer.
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
        if self.slots.len() == self.consumers.len() {
            let results = self.consumers.iter().map(|job| job.project(document));
            return REPLIES.encode_projections(frame, results);
        }

        REPLIES.encode_repeated(frame, &self.slots, |slot| {
            self.consumers[slot].project(document)
        })
    }
}

impl ParserOptions {
    pub fn decode(request: &str) -> Result<Self, Error> {
        serde_json::from_str(request).map_err(Error::request)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use markdown_runtime_wire::ErrorCode;
    use serde_json::json;
    use traq_markdown_grammar::Preset;
    use traq_markdown_processing::extraction::MessageExtractorOptions;

    fn options(jobs: serde_json::Value) -> ParserOptions {
        ParserOptions::decode(&json!({"document": "omit", "jobs": jobs}).to_string()).unwrap()
    }

    #[test]
    fn reference_projection_contains_only_ordered_candidates_with_utf8_offsets() {
        let document =
            grammar::parse(Preset::TraqV1.grammar(), "😀 @A", ParseMode::Inline).unwrap();
        let result = Consumer::PlanReferenceEmbedding.project(&document).unwrap();

        assert_eq!(
            serde_json::to_value(result).unwrap(),
            json!({"candidates": [
                {"start": 5, "end": 7, "raw": "@A", "name": "a", "kind": "user"},
                {"start": 5, "end": 7, "raw": "@A", "name": "a", "kind": "group"}
            ]})
        );
    }

    #[test]
    #[ignore = "measurement only"]
    fn benchmark_projection_slots() {
        use std::{hint::black_box, time::Instant};

        let source = "日😀 **abc** [text](https://example.org)\n\n".repeat(500);
        let document =
            grammar::parse(Preset::TraqV1.grammar(), &source, ParseMode::Document).unwrap();
        let job = DocumentProjection::PlainText(Default::default());
        let consumer = Consumer::prepare(&job).unwrap();
        let value = consumer.project(&document).unwrap();

        fn measure<T>(mut f: impl FnMut() -> T) -> u128 {
            let mut samples = [0; 7];

            for sample in &mut samples {
                let start = Instant::now();

                for _ in 0..20 {
                    black_box(f());
                }

                *sample = start.elapsed().as_nanos() / 20;
            }

            samples.sort_unstable();
            samples[3]
        }

        for slots in [1, 2, 16] {
            let jobs = vec![job.clone(); slots];
            let prepare = || {
                ProjectionConsumers::new()
                    .prepare_jobs(jobs.clone())
                    .unwrap()
            };
            let processor = prepare();
            let prepare_ns = measure(prepare);
            let project_ns = measure(|| consumer.project(black_box(&document)).unwrap());
            let encode_ns = measure(|| {
                REPLIES
                    .encode_projections(None, (0..slots).map(|_| Ok(&value)))
                    .unwrap()
            });
            let independent_ns = measure(|| {
                let results = (0..slots).map(|_| consumer.project(black_box(&document)));
                REPLIES.encode_projections(None, results).unwrap()
            });
            let total_ns = measure(|| processor.process(black_box(&document)).unwrap());

            println!(
                "slots={slots} prepare={prepare_ns} project_one={project_ns} encode={encode_ns} independent={independent_ns} total={total_ns} ns"
            );
        }
    }

    #[test]
    fn prepared_outputs_survive_the_cache_and_accept_new_sources_and_modes() {
        let request = r#"{
            "document": "withSyntax",
            "jobs": [{"kind":"plainText","options":{}}, {"kind":"unembedReferences"}]
        }"#;
        let plan = ProjectionConsumers::new()
            .prepare(ParserOptions::decode(request).unwrap())
            .unwrap();
        let grammar = Preset::TraqV1.grammar();

        for (mode, source, text) in [
            (ParseMode::Document, "**first**", "first"),
            (ParseMode::Inline, "**次**", "次"),
        ] {
            let parsed = grammar::parse_with_syntax(grammar, source, mode).unwrap();
            let expected = REPLIES
                .encode_projections(
                    Some(ReplyDocument::WithSyntax(&parsed)),
                    [Ok(text), Ok(source)],
                )
                .unwrap();
            assert_eq!(plan.execute(grammar, source, mode).unwrap(), expected);
        }
    }

    #[test]
    fn repeated_slots_copy_only_completed_results_within_the_reply_budget() {
        let mut calls = Vec::new();
        let bytes = REPLIES
            .encode_repeated(None, &[0, 1, 0, 0, 1], |slot| {
                calls.push(slot);
                Ok(["日\n", "😀"][slot])
            })
            .unwrap();

        assert_eq!(calls, [0, 1]);
        assert_eq!(
            bytes,
            REPLIES
                .encode_projections(
                    None,
                    [Ok("日\n"), Ok("😀"), Ok("日\n"), Ok("日\n"), Ok("😀")]
                )
                .unwrap()
        );

        let mut calls = Vec::new();
        let error = REPLIES
            .encode_repeated(None, &[0, 0, 1, 2], |slot| {
                calls.push(slot);
                if slot == 1 {
                    return Err(Error::request("invalid slot"));
                }

                Ok("ok")
            })
            .unwrap_err();
        assert_eq!(calls, [0, 1]);
        assert_eq!(error.message, "invalid slot");

        let large = "x".repeat(crate::limits::MAX_OUTPUT / 2);
        let error = REPLIES
            .encode_repeated(None, &[0, 0], |_| Ok(&large))
            .unwrap_err();
        assert_eq!(error.resource.as_deref(), Some("output_bytes"));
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
        assert_eq!(first.processor.slots, [0, 1, 0]);

        for index in 0..8 {
            let job = json!({"kind":"plainText","options":{"origin":format!("https://site{index}.example")}});
            consumers.prepare(options(json!([job]))).unwrap();
        }

        let next = consumers.prepare(request()).unwrap();
        assert!(Arc::ptr_eq(
            &first.processor.consumers[0],
            &next.processor.consumers[0]
        ));

        let output = first
            .execute(Preset::TraqV1.grammar(), "**first**", ParseMode::Inline)
            .unwrap();
        let expected = REPLIES
            .encode_projections(None, [Ok("first"), Ok("**first**"), Ok("first")])
            .unwrap();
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

        for invalid in [
            r#"{"ast":false,"syntax":true,"jobs":[]}"#,
            r#"{"document":"unknown","jobs":[]}"#,
            r#"{"source":"hello","document":"omit","jobs":[]}"#,
            r#"{"jobs":[]}"#,
        ] {
            assert!(ParserOptions::decode(invalid).is_err());
        }

        assert!(DocumentProcessor::prepare(r#"{"document":"omit","jobs":[]}"#).is_err());
        assert!(
            plan.execute(Preset::TraqV1.grammar(), "hello", ParseMode::Document)
                .is_ok()
        );
    }

    #[test]
    fn plain_text_cache_keys_use_effective_settings() {
        let mut consumers = ProjectionConsumers::new();
        let jobs = json!([
            {"kind": "plainText", "options": {}},
            {"kind": "plainText", "options": {
                "lineBreaks": "collapse",
                "attachmentLabel": "[添付ファイル]",
                "citationLabel": "[引用メッセージ]"
            }},
            {"kind": "plainText", "options": {"whitespace": "preserve"}},
            {"kind": "plainText", "options": {"whitespace": "preserve", "lineBreaks": "preserve"}},
            {"kind": "plainText", "options": {"whitespace": "preserve", "lineBreaks": "collapse"}},
            {"kind": "plainText", "options": {"attachmentLabel": ""}}
        ]);

        let plan = consumers.prepare(options(jobs)).unwrap();

        assert_eq!(plan.processor.slots, [0, 0, 1, 1, 2, 3]);
    }

    #[test]
    fn equivalent_origins_share_consumers_after_checking_the_raw_byte_limit() {
        let mut consumers = ProjectionConsumers::new();

        for kind in ["extract", "plainText"] {
            let job = |slashes| {
                json!({
                    "kind": kind,
                    "options": { "origin": format!("https://site{}", "/".repeat(slashes)) }
                })
            };
            let jobs = (0..=MAX_PROJECTION_JOBS).map(job).collect::<Vec<_>>();
            let plan = consumers.prepare(options(json!(jobs))).unwrap();
            let next = consumers.prepare(options(json!([job(1)]))).unwrap();

            assert_eq!(plan.consumer_count(), 1);
            assert_eq!(plan.processor.slots, vec![0; MAX_PROJECTION_JOBS + 1]);
            assert!(Arc::ptr_eq(
                &plan.processor.consumers[0],
                &next.processor.consumers[0]
            ));

            let invalid = options(json!([job(0), job(2049 - "https://site".len())]));
            let Err(error) = consumers.prepare(invalid) else {
                panic!("oversized origin reused a cached consumer");
            };

            assert_eq!(error.resource.as_deref(), Some("origin_bytes"));
            assert_eq!(error.actual, Some(2049));
            assert_eq!(error.path.as_deref(), Some("$.jobs[1].options"));
        }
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
        let options = |jobs| ParserOptions {
            document: DocumentOutput::Omit,
            jobs,
        };
        let plan = consumers.prepare(options(jobs.clone())).unwrap();

        assert_eq!(plan.consumer_count(), MAX_PROJECTION_JOBS);
        assert_eq!(plan.processor.slots.len(), jobs.len());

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
            format!("$.jobs[{}]", plan.processor.slots.len())
        );
    }
}
