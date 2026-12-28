use std::{cell::Cell, error::Error as _};
use traq_markdown::{
    Error, Output, ParseError, ProcessingError, Runtime, ast, extract_message,
    output::{Evaluation, Preparation, PreparedOutput},
    plain_text, references, v1,
};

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
    #[derive(Clone)]
    struct Sample<F>(F);

    impl<F: Fn() -> u32> Output for Sample<F> {
        type Value = u32;
        type Prepared = Self;

        fn prepare(self, _: &mut Preparation) -> Result<Self, Error> {
            Ok(self)
        }
    }

    impl<F: Fn() -> u32> PreparedOutput for Sample<F> {
        type Value = u32;

        fn evaluate(&self, _: &mut Evaluation<'_>) -> Result<u32, Error> {
            Ok((self.0)())
        }
    }

    let grammar = Runtime::new().compile(&v1()).unwrap();
    let pair = (Sample(|| 1), Sample(|| 2));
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

#[derive(Clone)]
struct FailsOnEmpty;

impl Output for FailsOnEmpty {
    type Value = ();
    type Prepared = Self;

    fn prepare(self, _: &mut Preparation) -> Result<Self, Error> {
        Ok(self)
    }
}

impl PreparedOutput for FailsOnEmpty {
    type Value = ();

    fn evaluate(&self, evaluation: &mut Evaluation<'_>) -> Result<(), Error> {
        if evaluation.document().source().is_empty() {
            return Err(Error::output(ProcessingError::ResourceLimit {
                resource: "fixture",
                limit: 1,
                actual: None,
            }));
        }

        Ok(())
    }
}

#[test]
fn failures_keep_the_typed_cause_skip_later_outputs_and_allow_reuse() {
    let grammar = Runtime::new().compile(&v1()).unwrap();
    let calls = Cell::new(0);
    let source = ast().map(|doc| doc.source().to_owned()).shared();
    let next = ast().map(|_| calls.set(calls.get() + 1));
    let parser = grammar
        .with_output((source.clone(), FailsOnEmpty, source, next))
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
