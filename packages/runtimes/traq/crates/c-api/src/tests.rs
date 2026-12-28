use super::*;
use markdown_runtime_frame::{REPLY_MAGIC, header, record, reply};
use serde_json::{Value, json};
use traq_markdown_grammar::Document;

const CORE_ONLY: &[u8] = br#"{"order":"commonmark","plugins":[{"plugin":"commonmark/core"}]}"#;

fn bytes(buffer: TfmBuffer) -> Vec<u8> {
    assert!(!buffer.data.is_null());
    assert!((1..=wire::limits::MAX_OUTPUT).contains(&buffer.len));

    // SAFETY: Each test transfers an original, previously unread result here.
    unsafe {
        let value = slice::from_raw_parts(buffer.data, buffer.len).to_vec();
        tfm_buffer_free(buffer);
        value
    }
}

fn take(buffer: TfmBuffer) -> Value {
    serde_json::from_slice(&bytes(buffer)).unwrap()
}

fn reply_sections(bytes: &[u8]) -> (&[u8], &[u8], &[u8]) {
    assert_eq!(reply::MAGIC.get_bytes(bytes), *REPLY_MAGIC);
    let (document, rest) = bytes[reply::SIZE..].split_at(reply::DOCUMENT.get(bytes));
    let (syntax, results) = rest.split_at(reply::SYNTAX.get(bytes));
    assert_eq!(results.len(), reply::RESULTS.get(bytes));

    (document, syntax, results)
}

fn document(buffer: TfmBuffer) -> Document {
    wire::binary::decode(&bytes(buffer)).unwrap()
}

fn first_kind(doc: &Document) -> String {
    wire::nodes::codec()
        .payload_for_encoding(doc.first_child().unwrap().data())
        .unwrap()
        .0
        .to_owned()
}

fn create<T>(
    constructor: unsafe extern "C" fn(*const u8, usize, *mut *mut T) -> TfmBuffer,
    config: Option<&[u8]>,
) -> *mut T {
    let mut handle = ptr::null_mut();
    let (data, len) = config.map_or((ptr::null(), 0), |bytes| (bytes.as_ptr(), bytes.len()));
    let reply = unsafe { constructor(data, len, &mut handle) };
    assert_eq!(take(reply), json!({"ok": null}));
    assert!(!handle.is_null());
    handle
}

unsafe fn prepare(grammar: *const TfmGrammar, options: &[u8]) -> *mut TfmParser {
    let mut parser = ptr::null_mut();
    let reply = unsafe { tfm_parser_create(grammar, options.as_ptr(), options.len(), &mut parser) };
    assert_eq!(take(reply), json!({"ok": null}));
    assert!(!parser.is_null());
    parser
}

#[test]
fn contract_describes_native_limits_and_grammar() {
    let reply = take(tfm_contract());
    let contract = &reply["ok"];
    assert_eq!(contract["limits"]["inputBytes"], MAX_INPUT);
    assert!(contract["limits"]["document"]["sourceBytes"].is_number());
    assert!(contract["limits"].get("memoryBytes").is_none());

    let contract_id = contract["contractId"].as_str().unwrap();
    assert_eq!(contract_id.len(), 64);
    assert!(contract_id.bytes().all(|byte| byte.is_ascii_hexdigit()));

    assert!(
        !contract["catalog"]["plugins"]
            .as_array()
            .unwrap()
            .is_empty()
    );
}

#[test]
fn buffers_outlive_inputs_other_calls_and_the_grammar() {
    let grammar = create(tfm_grammar_create, None);
    let source = "\u{feff}日😀\r\n\0**bold**";
    let mut input = source.as_bytes().to_vec();
    let (document, syntax, empty) = unsafe {
        let document = tfm_parse(grammar, input.as_ptr(), input.len(), 0);
        let syntax = tfm_parse_with_syntax(grammar, input.as_ptr(), input.len(), 0);
        input.fill(0);
        let empty = tfm_parse(grammar, ptr::null(), 0, 1);
        tfm_grammar_free(grammar);
        (document, syntax, empty)
    };
    let doc = bytes(document);
    let response = bytes(syntax);
    let (embedded, syntax, results) = reply_sections(&response);

    assert_eq!(wire::binary::decode(&doc).unwrap().source(), source);
    assert_eq!(embedded, doc);
    assert!(!syntax.is_empty());
    assert!(results.is_empty());
    assert_eq!(wire::binary::decode(&bytes(empty)).unwrap().source(), "");
}

#[test]
fn handles_keep_independent_grammars_and_modes() {
    let traq = create(tfm_grammar_create, None);
    let core = create(tfm_grammar_create, Some(CORE_ONLY));
    let source = b":stamp:";
    unsafe {
        for grammar in [traq, core, traq] {
            let reply = document(tfm_parse(grammar, source.as_ptr(), source.len(), 1));
            let expected = if grammar == traq {
                "traq.stamp"
            } else {
                "commonmark.text"
            };

            assert_eq!(first_kind(&reply), expected);
        }

        let reply = document(tfm_parse(core, source.as_ptr(), source.len(), 0));
        assert_eq!(first_kind(&reply), "commonmark.paragraph");
        tfm_grammar_free(core);
        tfm_grammar_free(traq);
    }
}

#[test]
fn ordered_projections_share_the_same_document_and_syntax_as_direct_parsing() {
    let grammar = create(tfm_grammar_create, None);
    let source = "**Hello** :stamp:";
    let direct = bytes(unsafe { tfm_parse_with_syntax(grammar, source.as_ptr(), source.len(), 0) });
    let (expected_document, expected_syntax, _) = reply_sections(&direct);

    for (mode, ast, syntax) in [
        ("omit", false, false),
        ("plain", true, false),
        ("withSyntax", true, true),
    ] {
        let options = json!({
            "document": mode,
            "jobs": [
                {"kind": "plainText", "options": {}},
                {"kind": "extract", "options": {}},
                {"kind": "planReferenceEmbedding"},
                {"kind": "unembedReferences"}
            ]
        })
        .to_string();
        let response = unsafe {
            let parser = prepare(grammar, options.as_bytes());
            let reply = tfm_parse_prepared(parser, source.as_ptr(), source.len(), 0);
            tfm_parser_free(parser);
            bytes(reply)
        };
        let (document, facts, results) = reply_sections(&response);
        assert_eq!(document, if ast { expected_document } else { &[] });
        assert_eq!(facts, if syntax { expected_syntax } else { &[] });

        let results: Value = serde_json::from_slice(results).unwrap();
        assert_eq!(results[0], "Hello :stamp:");
        assert_eq!(results[1]["messageMarkdown"], "**Hello** :stamp:");
        assert_eq!(results[2]["candidates"], json!([]));
        assert_eq!(results[3], "**Hello** :stamp:");
    }

    unsafe { tfm_grammar_free(grammar) };
}

#[test]
fn processor_reuses_the_supplied_tree_and_recovers_from_bad_input() {
    let options = br#"{"jobs":[{"kind":"plainText","options":{}},{"kind":"unembedReferences"}]}"#;
    let processor = create(tfm_processor_create, Some(options));
    let source = "**hello**";

    for (grammar, expected) in [(Some(CORE_ONLY), source), (None, "hello")] {
        let grammar = create(tfm_grammar_create, grammar);
        let frame = unsafe {
            let frame = bytes(tfm_parse(grammar, source.as_ptr(), source.len(), 1));
            tfm_grammar_free(grammar);
            frame
        };

        let error = take(unsafe { tfm_process(processor, frame.as_ptr(), 3) });
        assert_eq!(error["error"]["code"], "invalid_document");

        let reply = bytes(unsafe { tfm_process(processor, frame.as_ptr(), frame.len()) });
        let (document, syntax, results) = reply_sections(&reply);
        assert!(document.is_empty() && syntax.is_empty());
        assert_eq!(
            serde_json::from_slice::<Value>(results).unwrap(),
            json!([expected, source])
        );
    }

    unsafe { tfm_processor_free(processor) };
}

#[test]
fn processors_reject_document_requests_and_require_a_live_handle() {
    for request in [
        r#"{"document":"omit","jobs":[]}"#,
        r#"{"syntax":false,"jobs":[]}"#,
    ] {
        let mut processor = ptr::dangling_mut();
        let error =
            take(unsafe { tfm_processor_create(request.as_ptr(), request.len(), &mut processor) });

        assert!(processor.is_null());
        assert_eq!(error["error"]["code"], "invalid_request");
    }

    let error = take(unsafe { tfm_process(ptr::null(), ptr::null(), 0) });
    assert_eq!(error["error"]["code"], "not_configured");
    unsafe { tfm_processor_free(ptr::null_mut()) };
}

#[test]
fn prepared_parsers_own_their_grammar_and_options_and_accept_new_inputs() {
    let grammar = create(tfm_grammar_create, Some(CORE_ONLY));
    let mut options = br#"{"document":"plain","jobs":[]}"#.to_vec();
    let parser = unsafe { prepare(grammar, &options) };
    options.fill(0);
    unsafe { tfm_grammar_free(grammar) };

    for (mode, source, kind) in [
        (0, "foo", "commonmark.paragraph"),
        (1, ":stamp:", "commonmark.text"),
    ] {
        let reply =
            bytes(unsafe { tfm_parse_prepared(parser, source.as_ptr(), source.len(), mode) });
        let (frame, syntax, results) = reply_sections(&reply);
        let doc = wire::binary::decode(frame).unwrap();
        assert_eq!(doc.source(), source);
        assert_eq!(first_kind(&doc), kind);
        assert!(syntax.is_empty());
        assert_eq!(results, b"[]");
    }

    unsafe { tfm_parser_free(parser) };
}

#[test]
fn invalid_plans_are_rejected_before_publication() {
    let grammar = create(tfm_grammar_create, None);
    let mut parser = ptr::dangling_mut();

    unsafe {
        let error = take(tfm_parser_create(ptr::null(), ptr::null(), 0, &mut parser));
        assert_eq!(error["error"]["code"], "not_configured");
        assert!(parser.is_null());

        let error = take(tfm_parser_create(grammar, ptr::null(), 0, &mut parser));
        assert_eq!(error["error"]["code"], "invalid_request");
        assert!(parser.is_null());

        let invalid_syntax = br#"{"ast":false,"syntax":true,"jobs":[]}"#;
        let error = take(tfm_parser_create(
            grammar,
            invalid_syntax.as_ptr(),
            invalid_syntax.len(),
            &mut parser,
        ));
        assert_eq!(error["error"]["code"], "invalid_request");
        assert!(parser.is_null());

        for options in [
            r#"{"document":"plain","jobs":[{"kind":"unknown"}]}"#,
            r#"{"document":"plain","jobs":[],"source":"unexpected"}"#,
            r#"{"jobs":[]}"#,
        ] {
            parser = ptr::dangling_mut();
            let error = take(tfm_parser_create(
                grammar,
                options.as_ptr(),
                options.len(),
                &mut parser,
            ));
            assert_eq!(error["error"]["code"], "invalid_request");
            assert!(parser.is_null());
        }

        let overlong = json!({
            "document": "omit",
            "jobs": [{"kind":"extract", "options":{"origin":"x".repeat(2049)}}]
        })
        .to_string();
        let error = take(tfm_parser_create(
            grammar,
            overlong.as_ptr(),
            overlong.len(),
            &mut parser,
        ));
        assert_eq!(error["error"]["code"], "resource_limit");
        assert_eq!(error["error"]["path"], "$.jobs[0].options");
        assert!(parser.is_null());
        tfm_parser_free(parser);
        tfm_grammar_free(grammar);
    }
}

#[test]
fn empty_projection_jobs_return_a_json_array_after_parse_errors() {
    let grammar = create(tfm_grammar_create, None);
    let parser = unsafe { prepare(grammar, br#"{"document":"omit","jobs":[]}"#) };

    unsafe {
        let error = take(tfm_parse_prepared(ptr::null(), ptr::null(), 0, 0));
        assert_eq!(error["error"]["code"], "not_configured");
        let error = take(tfm_parse_prepared(parser, ptr::null(), 0, 2));
        assert_eq!(error["error"]["code"], "invalid_mode");
        let error = take(tfm_parse_prepared(parser, b"a\xff".as_ptr(), 2, 0));
        assert_eq!(error["error"]["code"], "invalid_utf8");
        assert_eq!(error["error"]["offset"], 1);

        let response = bytes(tfm_parse_prepared(parser, ptr::null(), 0, 1));
        let (document, syntax, results) = reply_sections(&response);
        assert!(document.is_empty());
        assert!(syntax.is_empty());
        assert_eq!(results, b"[]");
        tfm_parser_free(parser);
        tfm_grammar_free(grammar);
    }
}

#[test]
fn processors_match_projections_after_the_parser_is_freed() {
    let grammar = create(tfm_grammar_create, None);
    let user = "00000000-0000-0000-0000-000000000001";
    let file = "00000000-0000-0000-0000-000000000002";
    let origin = "https://q.example.test";
    let source =
        format!(r#"**!{{"type":"user","id":"{user}","raw":"@alice"}}** {origin}/files/{file}"#);
    let options = json!({"origin": origin});
    let request = json!({
        "document": "omit",
        "jobs": [{"kind": "extract", "options": options}, {"kind": "plainText", "options": options}]
    })
    .to_string();
    let ast = bytes(unsafe { tfm_parse(grammar, source.as_ptr(), source.len(), 0) });
    let response = unsafe {
        let parser = prepare(grammar, request.as_bytes());
        let reply = tfm_parse_prepared(parser, source.as_ptr(), source.len(), 0);
        tfm_parser_free(parser);
        bytes(reply)
    };
    let (_, _, results) = reply_sections(&response);
    let projected: Value = serde_json::from_slice(results).unwrap();
    unsafe { tfm_grammar_free(grammar) };

    let jobs = json!({"jobs":[
        {"kind":"extract","options":options},
        {"kind":"plainText","options":options},
        {"kind":"extract","options":{}}
    ]})
    .to_string();
    let processor = create(tfm_processor_create, Some(jobs.as_bytes()));
    drop(jobs);

    for _ in 0..2 {
        let results = unsafe { process_results(processor, &ast) };
        assert_eq!(results[0], projected[0]);
        assert_eq!(results[0]["references"]["mentions"], json!([user]));
        assert_eq!(results[0]["attachments"], json!([file]));
        assert_eq!(results[0]["messageMarkdown"], "**@alice** [添付ファイル]");
        assert_eq!(results[1], projected[1]);
        assert_eq!(results[1], "@alice [添付ファイル]");
        assert_eq!(results[2]["attachments"], json!([]));
    }

    unsafe { tfm_processor_free(processor) };
}

unsafe fn process_results(processor: *const TfmProcessor, ast: &[u8]) -> Value {
    let response = bytes(unsafe { tfm_process(processor, ast.as_ptr(), ast.len()) });
    let (document, syntax, results) = reply_sections(&response);
    assert!(document.is_empty() && syntax.is_empty());
    serde_json::from_slice(results).unwrap()
}

const EXTRACT_AND_RENDER: &[u8] =
    br#"{"jobs":[{"kind":"extract","options":{}},{"kind":"plainText","options":{}}]}"#;

#[test]
fn processors_follow_the_supplied_ast_for_the_same_source() {
    let source = r#"!{"type":"user","id":"00000000-0000-0000-0000-000000000001","raw":"@alice"}"#;
    let processor = create(tfm_processor_create, Some(EXTRACT_AND_RENDER));

    unsafe {
        for (config, expected) in [(Some(CORE_ONLY), source), (None, "@alice")] {
            let grammar = create(tfm_grammar_create, config);
            let ast = bytes(tfm_parse(grammar, source.as_ptr(), source.len(), 1));
            tfm_grammar_free(grammar);

            let results = process_results(processor, &ast);
            assert_eq!(results[0]["messageMarkdown"], expected);
            assert_eq!(results[1], expected);
        }

        tfm_processor_free(processor);
    }
}

#[test]
fn processor_creation_rejects_bad_options_and_clears_output_slots() {
    let unknown = br#"{"jobs":[{"kind":"extract","options":{"whitespace":"preserve"}}]}"#;
    let overlong =
        json!({"jobs":[{"kind":"plainText","options":{"origin": "x".repeat(2049)}}]}).to_string();
    let mut processor = ptr::dangling_mut();

    unsafe {
        let reply = take(tfm_processor_create(
            unknown.as_ptr(),
            unknown.len(),
            &mut processor,
        ));
        assert_eq!(reply["error"]["code"], "invalid_request");
        assert!(processor.is_null());

        processor = ptr::dangling_mut();
        let reply = take(tfm_processor_create(
            overlong.as_ptr(),
            overlong.len(),
            &mut processor,
        ));
        assert_eq!(reply["error"]["code"], "resource_limit");
        assert_eq!(reply["error"]["resource"], "origin_bytes");
        assert_eq!(reply["error"]["limit"], 2048);
        assert_eq!(reply["error"]["actual"], 2049);
        assert!(processor.is_null());
    }
}

#[test]
fn processors_validate_the_document_and_recover_after_errors() {
    let grammar = create(tfm_grammar_create, None);
    let source = b"one\n\ntwo";
    let ast = bytes(unsafe { tfm_parse(grammar, source.as_ptr(), source.len(), 0) });
    unsafe { tfm_grammar_free(grammar) };
    let mut invalid = ast.clone();
    record::END_BYTE.put(&mut invalid[header::SIZE..], 100);
    let options = br#"{"jobs":[{"kind":"extract","options":{}},{"kind":"plainText","options":{"whitespace":"preserve"}},{"kind":"plainText","options":{}}]}"#;
    let processor = create(tfm_processor_create, Some(options));

    unsafe {
        let reply = take(tfm_process(processor, b"a\xff".as_ptr(), 2));
        assert_eq!(reply["error"]["code"], "invalid_document");
        let reply = take(tfm_process(processor, invalid.as_ptr(), invalid.len()));
        assert_eq!(reply["error"]["code"], "invalid_document");
        assert_eq!(reply["error"]["path"], "$.children[0]");

        let results = process_results(processor, &ast);
        assert_eq!(results[0]["messageMarkdown"], "one\n\ntwo");
        assert!(results[1].as_str().unwrap().contains('\n'));
        assert_eq!(results[2], "one two");
        tfm_processor_free(processor);
    }
}

#[test]
fn failed_creation_does_not_publish_a_handle() {
    let invalid = br#"{"order":"traq/v1","plugins":[{"plugin":"missing"}]}"#;
    let mut slot = ptr::dangling_mut();
    unsafe {
        let reply = take(tfm_grammar_create(
            invalid.as_ptr(),
            invalid.len(),
            &mut slot,
        ));
        assert_eq!(reply["error"]["code"], "invalid_grammar");
        assert_eq!(reply["error"]["path"], "$.plugins[0]");
        assert!(slot.is_null());
        for (data, len) in [(ptr::null(), 1), (invalid.as_ptr(), 0)] {
            let reply = take(tfm_grammar_create(data, len, &mut slot));
            assert_eq!(reply["error"]["code"], "invalid_request");
            assert!(slot.is_null());
        }
        let reply = take(tfm_grammar_create(ptr::null(), 0, ptr::null_mut()));
        assert_eq!(reply["error"]["code"], "invalid_request");
        tfm_grammar_free(ptr::null_mut());
        tfm_buffer_free(TfmBuffer {
            data: ptr::null(),
            len: 0,
        });
    }
}

#[test]
fn invalid_calls_preserve_error_details_and_allow_reuse() {
    let grammar = create(tfm_grammar_create, None);
    let invalid = b"a\xff";
    let long_source = vec![b'x'; wire::limits::metadata().document.source_bytes + 1];
    let long_request = vec![b'x'; MAX_INPUT + 1];
    unsafe {
        let error = take(tfm_parse(ptr::null(), ptr::null(), 0, 0));
        assert_eq!(error["error"]["code"], "not_configured");
        let error = take(tfm_parse(grammar, ptr::null(), 1, 0));
        assert_eq!(error["error"]["code"], "invalid_request");
        let error = take(tfm_parse_with_syntax(grammar, ptr::null(), 0, 2));
        assert_eq!(error["error"]["code"], "invalid_mode");
        let error = take(tfm_parse(grammar, invalid.as_ptr(), invalid.len(), 0));
        assert_eq!(error["error"]["code"], "invalid_utf8");
        assert_eq!(error["error"]["offset"], 1);
        for (bytes, resource) in [(long_source, "source_bytes"), (long_request, "input_bytes")] {
            let error = take(tfm_parse(grammar, bytes.as_ptr(), bytes.len(), 0));
            assert_eq!(error["error"]["code"], "resource_limit");
            assert_eq!(error["error"]["resource"], resource);
            assert_eq!(error["error"]["limit"], bytes.len() - 1);
            assert_eq!(error["error"]["actual"], bytes.len());
        }
        assert_eq!(document(tfm_parse(grammar, ptr::null(), 0, 0)).source(), "");
        tfm_grammar_free(grammar);
    }
}

#[test]
fn handles_can_be_read_concurrently() {
    let grammar = TfmGrammar(presets::traq::v1::grammar().clone());
    let processor = TfmProcessor(
        wire::DocumentProcessor::prepare(std::str::from_utf8(EXTRACT_AND_RENDER).unwrap()).unwrap(),
    );
    let options = r#"{"document":"plain","jobs":[{"kind":"plainText","options":{}}]}"#;
    let parser = grammar.prepare(options).unwrap();

    std::thread::scope(|scope| {
        let (grammar, parser, processor) = (&grammar, &parser, &processor);

        for (source, text) in [
            ("one", "one"),
            ("二", "二"),
            ("**3**", "3"),
            (":stamp:", ":stamp:"),
        ] {
            scope.spawn(move || {
                let ast = bytes(unsafe { tfm_parse(grammar, source.as_ptr(), source.len(), 0) });
                assert_eq!(wire::binary::decode(&ast).unwrap().source(), source);

                let processed = unsafe { process_results(processor, &ast) };
                assert_eq!(processed[0]["messageMarkdown"], source);
                assert_eq!(processed[1], text);

                let response =
                    bytes(unsafe { tfm_parse_prepared(parser, source.as_ptr(), source.len(), 0) });
                let (frame, _, results) = reply_sections(&response);
                assert_eq!(frame, ast);
                assert_eq!(
                    serde_json::from_slice::<Value>(results).unwrap(),
                    json!([text])
                );
            });
        }
    });
}

#[test]
#[cfg(panic = "unwind")]
fn unwinding_discards_partial_replies() {
    let reply = take(respond(|output| {
        output.reply(&Ok(1));
        panic!("private failure");
    }));
    assert_eq!(reply["error"]["code"], "internal_error");
    assert!(reply.get("ok").is_none());
    assert!(!reply.to_string().contains("private failure"));
}
