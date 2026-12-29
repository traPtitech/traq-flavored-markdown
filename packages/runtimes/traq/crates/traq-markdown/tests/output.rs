use std::{cell::Cell, convert::Infallible, error::Error as _};
use traq_markdown::{
    EmbeddedInfo, EmbeddedKind, Error, Output, ParseError, ProcessingError, Runtime, ast,
    extract_message, output::prepared, plain_text, references, v1,
};

#[test]
fn extracted_references_distinguish_group_membership_from_direct_mentions() {
    let parser = Runtime::new()
        .compile(&v1())
        .unwrap()
        .with_output(extract_message(Default::default()))
        .unwrap();
    let source = r#"!{"type":"group","raw":"@team","id":"ABCDEF01-1234-4567-8123-123456789ABC"}"#;
    let refs = parser.parse_inline(source).unwrap().references;
    let [EmbeddedInfo { kind, id, .. }] = refs.embeddings.as_slice() else {
        panic!("expected one group embedding");
    };

    assert_eq!(*kind, EmbeddedKind::Group);
    assert_eq!(id, "ABCDEF01-1234-4567-8123-123456789ABC");
    assert_eq!(refs.group_mentions, [id.to_ascii_lowercase()]);
    assert!(refs.mentions_user("00000000-0000-0000-0000-000000000003", [id.as_str()]));
    assert!(!refs.mentions_user(id, []));
}

#[test]
fn parsers_and_processors_own_their_settings_and_share_a_definition() {
    let runtime = Runtime::new();
    let grammar = runtime.compile(&v1()).unwrap();
    let output = (
        plain_text(Default::default()),
        extract_message(Default::default()),
    );
    let messages = grammar.with_output(&output).unwrap();
    let processor = runtime.prepare(output).unwrap();
    let editor = grammar.with_output(ast().with_syntax()).unwrap();
    let source = "**こんにちは**";
    let document = editor.parse_inline(source).unwrap();
    drop(grammar);

    let expected = processor.process(&document).unwrap();
    assert_eq!(expected.0, "こんにちは");
    assert_eq!(expected.1.message_markdown, source);
    assert_eq!(messages.parse_inline(source).unwrap(), expected);
    assert_eq!(messages.parse("**hello**").unwrap().0, "hello");
    assert_eq!(document.source(), source);
}

#[test]
fn each_shared_output_runs_once_per_parse_across_maps_and_nested_tuples() {
    let grammar = Runtime::new().compile(&v1()).unwrap();
    let counts = Cell::new(0);
    let doubles = Cell::new(0);
    let count = ast()
        .map(|document| {
            counts.set(counts.get() + 1);
            document.node_count()
        })
        .shared();
    let double = count
        .clone()
        .map(|value| {
            doubles.set(doubles.get() + 1);
            value * 2
        })
        .shared();

    let parser = grammar
        .with_output((count.clone(), (double.clone(), count), double))
        .unwrap();

    assert_eq!(parser.parse_inline("x").unwrap(), (1, (2, 1), 2));
    assert_eq!((counts.get(), doubles.get()), (1, 1));

    assert_eq!(parser.parse("x").unwrap(), (2, (4, 2), 4));
    assert_eq!((counts.get(), doubles.get()), (2, 2));
}

#[test]
fn borrowing_and_cloning_settings_keep_evaluations_independent() {
    let grammar = Runtime::new().compile(&v1()).unwrap();
    let calls = Cell::new(0);
    let next = ast().map(|_| {
        calls.set(calls.get() + 1);
        calls.get()
    });

    let parser = grammar.with_output((&next, &next, next.clone())).unwrap();
    assert_eq!(parser.parse("x").unwrap(), (1, 2, 3));
}

#[test]
fn separate_shared_handles_have_independent_results_even_with_identical_settings() {
    let grammar = Runtime::new().compile(&v1()).unwrap();
    let calls = Cell::new(0);
    let next = ast().map(|_| {
        calls.set(calls.get() + 1);
        calls.get()
    });

    let first = next.clone().shared();
    let second = next.shared();
    let parser = grammar
        .with_output((first.clone(), second.clone(), first, second))
        .unwrap();

    assert_eq!(parser.parse("x").unwrap(), (1, 2, 1, 2));
}

#[test]
fn distinct_mappings_with_the_same_result_type_remain_independent() {
    let grammar = Runtime::new().compile(&v1()).unwrap();
    let first = ast().map(|_| 10);
    let second = ast().map(|_| 20);
    let parser = grammar.with_output((&first, &second, &first)).unwrap();

    assert_eq!(parser.parse("").unwrap(), (10, 20, 10));
}

#[test]
fn borrowed_zero_sized_outputs_can_occupy_the_same_address() {
    let grammar = Runtime::new().compile(&v1()).unwrap();
    let pair = (
        prepared(|| Ok::<_, Infallible>(()), |_, _| Ok(1u32)),
        prepared(|| Ok::<_, Infallible>(()), |_, _| Ok(2u32)),
    );
    assert_eq!(size_of_val(&pair), 0);

    let borrowed = grammar.with_output((&pair.0, &pair.1)).unwrap();
    let moved = grammar.with_output(pair).unwrap();

    assert_eq!(borrowed.parse("x").unwrap(), (1, 2));
    assert_eq!(moved.parse("x").unwrap(), (1, 2));
}

#[test]
fn ordinary_outputs_allow_non_clone_results_and_borrowed_captures() {
    struct Owned<'a>(&'a str, usize);

    let label = String::from("nodes");
    let grammar = Runtime::new().compile(&v1()).unwrap();
    let output = ast().map(|document| Owned(&label, document.node_count()));
    let borrowed = grammar.with_output(&output).unwrap();
    let moved = grammar.with_output(output).unwrap();

    for parser in [borrowed, moved] {
        let Owned(name, count) = parser.parse("hello").unwrap();
        assert_eq!((name, count), ("nodes", 2));
    }
}

#[test]
fn syntax_and_ordinary_ast_share_one_snapshot_but_not_the_next_parse() {
    let grammar = Runtime::new().compile(&v1()).unwrap();
    let parser = grammar.with_output((ast(), ast().with_syntax())).unwrap();
    let source = "**x**\n\n[asset]: /image";
    let (plain, syntax) = parser.parse(source).unwrap();
    let (next, _) = parser.parse(source).unwrap();
    let strong = plain.nodes().nth(1).unwrap();

    assert!(syntax.contains(strong));
    assert_eq!(syntax.syntax_for(strong).unwrap().markers.len(), 2);
    assert_eq!(syntax.detached_markers().len(), 1);
    assert!(!next.contains(strong));
    assert!(syntax.syntax_for(next.nodes().nth(1).unwrap()).is_none());
}

#[test]
fn a_reference_plan_outlives_the_source_document_and_parser() {
    let plan = {
        let grammar = Runtime::new().compile(&v1()).unwrap();
        let parser = grammar.with_output(references::embedding_plan()).unwrap();
        parser.parse(&String::from("😀 @alice")).unwrap()
    };

    assert_eq!(plan.apply(|_, _| None).unwrap(), "😀 @alice");

    let embedded = plan
        .apply(|_, _| Some("00000000-0000-0000-0000-000000000001".into()))
        .unwrap();
    let grammar = Runtime::new().compile(&v1()).unwrap();
    let parser = grammar
        .with_output(references::unembedded_source())
        .unwrap();

    assert_eq!(parser.parse(&embedded).unwrap(), "😀 @alice");
}

#[test]
fn failures_keep_the_typed_cause_skip_later_outputs_and_allow_reuse() {
    let grammar = Runtime::new().compile(&v1()).unwrap();
    let calls = Cell::new(0);
    let source = ast().map(|doc| doc.source().to_owned()).shared();
    let next = ast().map(|_| calls.set(calls.get() + 1));

    let validate = prepared(
        || Ok(()),
        |_, document| {
            if document.source().is_empty() {
                return Err(ProcessingError::ResourceLimit {
                    resource: "fixture",
                    limit: 1,
                    actual: None,
                });
            }

            Ok(())
        },
    );

    let parser = grammar
        .with_output((source.clone(), validate, source, next))
        .unwrap();
    let error = parser.parse("").unwrap_err();

    assert!(matches!(error, Error::Output(_)));
    assert!(error.source().unwrap().is::<ProcessingError>());
    assert!(matches!(
        parser.parse(&"a".repeat(65537)),
        Err(Error::Parse(ParseError::ResourceLimit { .. }))
    ));
    assert_eq!(calls.get(), 0);

    let (first, (), repeated, ()) = parser.parse("again").unwrap();
    assert_eq!(first, "again");
    assert_eq!(repeated, first);
    assert_eq!(calls.get(), 1);
}

#[test]
fn shared_consumers_initialize_once_per_plan_and_evaluate_once_per_document() {
    let runtime = Runtime::new();
    let grammar = runtime.compile(&v1()).unwrap();
    let initialized = Cell::new(0);
    let output = prepared(
        || {
            initialized.set(initialized.get() + 1);
            Ok::<_, Infallible>(Cell::new(0))
        },
        |calls, document| {
            calls.set(calls.get() + 1);
            Ok((calls.get(), document.source().len()))
        },
    )
    .shared();

    let outputs = (&output, &output);
    let parser = grammar.with_output((ast(), outputs)).unwrap();
    let processor = runtime.prepare(outputs).unwrap();
    assert_eq!(initialized.get(), 2);

    let (doc, first) = parser.parse("abc").unwrap();
    assert_eq!(first, ((1, 3), (1, 3)));
    assert_eq!(parser.parse_inline("x").unwrap().1, ((2, 1), (2, 1)));
    assert_eq!(processor.process(&doc).unwrap(), first);
    assert_eq!(initialized.get(), 2);
}

#[test]
fn initialization_preserves_the_typed_error_and_skips_later_consumers() {
    let called = Cell::new(false);
    let invalid = prepared(
        || Err(std::io::Error::other("invalid options")),
        |_: &(), _| Ok(()),
    );
    let next = prepared(
        || {
            called.set(true);
            Ok::<_, Infallible>(())
        },
        |_, _| Ok(()),
    );

    let Err(error) = Runtime::new().prepare((invalid, next)) else {
        panic!("expected preparation to fail");
    };

    assert!(error.source().unwrap().is::<std::io::Error>());
    assert!(!called.get());
}
