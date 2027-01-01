use super::input::ProjectionInput;
use super::*;
use crate::limits::MAX_DISTINCT_PROJECTION_JOBS;
use markdown_runtime_wire::ErrorCode;
use serde_json::json;
use traq_markdown_grammar::Preset;
use traq_markdown_processing::extraction::MessageExtractorOptions;

fn options(jobs: serde_json::Value) -> ParserOptions {
    ParserOptions::decode(&json!({"document": "omit", "jobs": jobs}).to_string()).unwrap()
}

#[test]
fn reference_projection_contains_only_ordered_candidates_with_utf8_offsets() {
    let document = grammar::parse(Preset::TraqV1.grammar(), "😀 @A", ParseMode::Inline).unwrap();
    let result = Consumer::PlanReferenceEmbedding
        .project(&mut ProjectionInput::new(&document))
        .unwrap();

    assert_eq!(
        serde_json::to_value(result).unwrap(),
        json!({"targets": [{
            "start": 5, "raw": "@A", "prefixes": [
                {"end":7, "count":1, "name":"a", "kinds":["user", "group"]}
            ]
        }]})
    );
}

#[test]
#[ignore = "measurement only"]
fn benchmark_projection_slots() {
    use std::{hint::black_box, time::Instant};

    let source = "日😀 **abc** [text](https://example.org)\n\n".repeat(500);
    let document = grammar::parse(Preset::TraqV1.grammar(), &source, ParseMode::Document).unwrap();
    let job = DocumentProjection::PlainText(Default::default());
    let consumer = Consumer::prepare(&job).unwrap();
    let value = consumer
        .project(&mut ProjectionInput::new(&document))
        .unwrap();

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
        let project_ns = measure(|| {
            consumer
                .project(&mut ProjectionInput::new(black_box(&document)))
                .unwrap()
        });
        let encode_ns = measure(|| {
            REPLIES
                .encode_projections(None, (0..slots).map(|_| Ok(&value)))
                .unwrap()
        });
        let independent_ns = measure(|| {
            let results = (0..slots)
                .map(|_| consumer.project(&mut ProjectionInput::new(black_box(&document))));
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
    assert_eq!(first.processor.consumer_index_by_request, [0, 1, 0]);

    for index in 0..8 {
        let job =
            json!({"kind":"plainText","options":{"origin":format!("https://site{index}.example")}});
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
    assert_eq!(
        consumers.shared.len(),
        1,
        "rejected requests must leave the consumer cache intact"
    );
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

    assert_eq!(plan.processor.consumer_index_by_request, [0, 0, 1, 1, 2, 3]);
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
        let jobs = (0..=MAX_DISTINCT_PROJECTION_JOBS)
            .map(job)
            .collect::<Vec<_>>();
        let plan = consumers.prepare(options(json!(jobs))).unwrap();
        let next = consumers.prepare(options(json!([job(1)]))).unwrap();

        assert_eq!(plan.consumer_count(), 1);
        assert_eq!(
            plan.processor.consumer_index_by_request,
            vec![0; MAX_DISTINCT_PROJECTION_JOBS + 1]
        );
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
    let mut jobs = vec![DocumentProjection::PlanReferenceEmbedding; MAX_DISTINCT_PROJECTION_JOBS];
    jobs.push(DocumentProjection::UnembedReferences);
    jobs.extend((0..MAX_DISTINCT_PROJECTION_JOBS - 2).map(|index| {
        DocumentProjection::Extract(MessageExtractorOptions {
            origin: index.to_string(),
        })
    }));
    let options = |jobs| ParserOptions {
        document: DocumentOutput::Omit,
        jobs,
    };
    let plan = consumers.prepare(options(jobs.clone())).unwrap();

    assert_eq!(plan.consumer_count(), MAX_DISTINCT_PROJECTION_JOBS);
    assert_eq!(plan.processor.consumer_index_by_request.len(), jobs.len());

    jobs.push(DocumentProjection::PlainText(Default::default()));
    let Err(error) = consumers.prepare(options(jobs)) else {
        panic!("an extra distinct job was accepted");
    };
    assert!(matches!(error.code, ErrorCode::ResourceLimit));
    assert_eq!(error.resource.as_deref(), Some("projection_jobs"));
    assert_eq!(error.limit, Some(MAX_DISTINCT_PROJECTION_JOBS as u32));
    assert_eq!(error.actual, Some(MAX_DISTINCT_PROJECTION_JOBS as u32 + 1));
    assert_eq!(
        error.path.as_deref().unwrap(),
        format!("$.jobs[{}]", plan.processor.consumer_index_by_request.len())
    );
}

#[test]
fn reference_projection_shares_prefixes_and_preserves_unicode_case_mapping() {
    let source = format!("@{} ＠ΟΣΑ", "A".repeat(32));
    let document = grammar::parse(Preset::TraqV1.grammar(), &source, ParseMode::Inline).unwrap();
    let result = Consumer::PlanReferenceEmbedding
        .project(&mut ProjectionInput::new(&document))
        .unwrap();
    let value = serde_json::to_value(result).unwrap();
    let targets = value["targets"].as_array().unwrap();

    assert_eq!(targets.len(), 2);
    let prefixes = targets[0]["prefixes"].as_array().unwrap();
    assert_eq!(prefixes.len(), 2);
    assert_eq!(
        prefixes[0],
        json!({
            "end": 33, "count": 2, "name": "a".repeat(32), "kinds": ["user"]
        })
    );
    assert_eq!(
        prefixes[1],
        json!({
            "end": 31, "count": 30, "name": "a".repeat(30), "kinds": ["user", "group"]
        })
    );
    assert_eq!(targets[1]["prefixes"][0]["count"], 1);
    assert_eq!(targets[1]["prefixes"][0]["name"], "οσα");
    assert_eq!(targets[1]["prefixes"][1]["name"], "ος");
}

#[test]
fn mixed_projections_match_independent_results_in_request_order() {
    let plan = DocumentProjection::PlanReferenceEmbedding;
    let unembed = DocumentProjection::UnembedReferences;
    let plain = DocumentProjection::PlainText(Default::default());
    let extract = DocumentProjection::Extract(Default::default());
    let local = DocumentProjection::Extract(MessageExtractorOptions {
        origin: "https://q.example.test".into(),
    });

    let cases = [
        (Analysis::Direct, vec![&extract, &plain, &extract]),
        (Analysis::Direct, vec![&plan, &plan]),
        (Analysis::Indexed, vec![&extract, &local]),
        (Analysis::Indexed, vec![&unembed, &extract, &unembed]),
        (Analysis::IndexedWithPlan, vec![&unembed, &plan]),
        (
            Analysis::IndexedWithPlan,
            vec![&plan, &plain, &local, &extract, &unembed, &plan],
        ),
        (Analysis::IndexedWithPlan, vec![&local, &extract, &plan]),
    ];

    let sources = [
        r#"😀 @first **@second** [@skip](https://q.example.test/files/abcdef00-0000-0000-0000-000000000001) `@skip`"#,
        r#"!! !{"type":"user","id":"ABCDEF00-0000-0000-0000-000000000001","raw":"@Alice"} !! !{"type":"file","id":"invalid","raw":"file"}"#,
        "<https://q.example.test/messages/abcdef00-0000-0000-0000-000000000002> #channel",
        "",
    ];

    for (analysis, jobs) in cases {
        let processor = ProjectionConsumers::new()
            .prepare_jobs(jobs.into_iter().cloned().collect())
            .unwrap();

        assert_eq!(processor.analysis, analysis);

        for source in sources {
            let document =
                grammar::parse(Preset::TraqV1.grammar(), source, ParseMode::Document).unwrap();
            let results = processor.consumer_index_by_request.iter().map(|&slot| {
                processor.consumers[slot].project(&mut ProjectionInput::new(&document))
            });

            let expected = REPLIES.encode_projections(None, results).unwrap();
            assert_eq!(processor.process(&document).unwrap(), expected, "{source}");
        }
    }
}
