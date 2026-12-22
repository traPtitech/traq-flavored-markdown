use std::{cell::Cell, error::Error as _};
use traq_markdown::{
    Error, MessageExtractor, Output, ParseError, PlainTextRenderer, ProcessingError, ast, compile,
    output::{Evaluation, Preparation, PreparedOutput},
    references, v1,
};

#[test]
fn parsers_own_borrowed_consumer_settings_and_share_the_compiled_grammar() {
    let grammar = compile(&v1()).unwrap();
    let renderer = PlainTextRenderer::new(Default::default()).unwrap();
    let extractor = MessageExtractor::new(Default::default()).unwrap();
    let messages = grammar.with_output((&renderer, &extractor)).unwrap();
    let editor = grammar.with_output(ast().with_syntax()).unwrap();
    let source = "**こんにちは**";
    let document = editor.parse_inline(source).unwrap();
    let expected = (
        renderer.render(&document).unwrap(),
        extractor.extract(&document).unwrap(),
    );

    drop((renderer, extractor, grammar));
    assert_eq!(messages.parse_inline(source).unwrap(), expected);
    assert_eq!(messages.parse("**hello**").unwrap().0, "hello");
    assert_eq!(document.source(), source);
}

#[test]
fn each_borrowed_output_runs_once_per_parse_across_maps_and_nested_tuples() {
    let grammar = compile(&v1()).unwrap();
    let calls = Cell::new(0);
    let count = ast().map(|document| {
        calls.set(calls.get() + 1);
        document.node_count()
    });
    let double = (&count).map(|value| value * 2);
    let parser = grammar
        .with_output((&count, (&double, &count), &double))
        .unwrap();

    drop(double);
    drop(count);
    assert_eq!(parser.parse_inline("x").unwrap(), (1, (2, 1), 2));
    assert_eq!(calls.get(), 1);
    assert_eq!(parser.parse("x").unwrap(), (2, (4, 2), 4));
    assert_eq!(calls.get(), 2);
}

#[test]
fn distinct_mappings_with_the_same_result_type_remain_independent() {
    let grammar = compile(&v1()).unwrap();
    let first = ast().map(|_| 10);
    let second = ast().map(|_| 20);
    let parser = grammar.with_output((&first, &second, &first)).unwrap();

    assert_eq!(parser.parse("").unwrap(), (10, 20, 10));
}

#[test]
fn moved_outputs_allow_non_clone_results_and_borrowed_captures() {
    struct Owned<'a>(&'a str, usize);

    let label = String::from("nodes");
    let grammar = compile(&v1()).unwrap();
    let output = ast().map(|document| Owned(&label, document.node_count()));
    let parser = grammar.with_output(output).unwrap();
    let Owned(name, count) = parser.parse("hello").unwrap();

    assert_eq!((name, count), ("nodes", 2));
}

#[test]
fn syntax_and_ordinary_ast_share_one_snapshot_but_not_the_next_parse() {
    let grammar = compile(&v1()).unwrap();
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
        let grammar = compile(&v1()).unwrap();
        let parser = grammar.with_output(references::embedding_plan()).unwrap();
        parser.parse(&String::from("😀 @alice")).unwrap()
    };

    assert_eq!(plan.apply(|_, _| None).unwrap(), "😀 @alice");

    let embedded = plan
        .apply(|_, _| Some("00000000-0000-0000-0000-000000000001".into()))
        .unwrap();
    let grammar = compile(&v1()).unwrap();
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

    fn evaluate(&self, evaluation: &mut Evaluation) -> Result<(), Error> {
        if evaluation.document().source().is_empty() {
            return Err(Error::output(ProcessingError::ResourceLimit {
                resource: "fixture",
                limit: 1,
            }));
        }

        Ok(())
    }
}

#[test]
fn failures_keep_the_typed_cause_skip_later_outputs_and_allow_reuse() {
    let grammar = compile(&v1()).unwrap();
    let calls = Cell::new(0);
    let next = ast().map(|_| calls.set(calls.get() + 1));
    let parser = grammar.with_output((FailsOnEmpty, next)).unwrap();
    let error = parser.parse("").unwrap_err();

    assert!(matches!(error, Error::Output(_)));
    assert!(error.source().unwrap().is::<ProcessingError>());
    assert!(matches!(
        parser.parse(&"a".repeat(65537)),
        Err(Error::Parse(ParseError::ResourceLimit { .. }))
    ));
    assert_eq!(calls.get(), 0);

    parser.parse("again").unwrap();
    assert_eq!(calls.get(), 1);
}
