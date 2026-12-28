use std::{cell::Cell, error::Error as _};
use traq_markdown::{
    Error, MessageExtractorOptions, Output, ProcessingError, Runtime, ast, extract_message,
    minimal, plain_text, v1,
};

#[test]
fn processing_observes_the_input_grammar_and_preserves_node_identity() {
    let runtime = Runtime::new();
    let output = (ast(), plain_text(Default::default()));
    let processor = runtime.prepare(&output).unwrap();
    let source = "**hello**";

    for (grammar, expected) in [(minimal(), source), (v1(), "hello")] {
        let parser = runtime
            .compile(&grammar)
            .unwrap()
            .with_output(&output)
            .unwrap();
        let (document, text) = parser.parse_inline(source).unwrap();
        let (processed, projected) = processor.process(&document).unwrap();

        assert_eq!(text, expected);
        assert_eq!(projected, text);
        assert!(processed.contains(document.first_child().unwrap()));
    }
}

#[test]
fn both_paths_validate_settings_at_preparation() {
    let output = extract_message(MessageExtractorOptions {
        origin: "x".repeat(2049),
    });
    let runtime = Runtime::new();
    let grammar = runtime.compile(&v1()).unwrap();

    for error in [
        runtime.prepare(&output).err().unwrap(),
        grammar.with_output(output).err().unwrap(),
    ] {
        assert!(error.source().unwrap().is::<ProcessingError>());
    }
}

#[test]
fn failure_drops_shared_results_and_skips_later_outputs() {
    struct Measurement<'a>(&'a str, usize);

    let runtime = Runtime::new();
    let grammar = runtime.compile(&v1()).unwrap();
    let reader = grammar.with_output(ast()).unwrap();
    let empty = reader.parse("").unwrap();
    let nonempty = reader.parse("ok").unwrap();
    let label = String::from("length");
    let calls = Cell::new(0);
    let completed = Cell::new(0);
    let length = ast()
        .map(|doc| {
            calls.set(calls.get() + 1);
            doc.source().len()
        })
        .shared();
    let measured = length.clone().try_map(|size| {
        if size == 0 {
            return Err(std::io::Error::other("empty input"));
        }

        Ok(Measurement(&label, size))
    });
    let done = length.map(|size| {
        completed.set(completed.get() + 1);
        size
    });

    let output = (measured, done);
    let processor = runtime.prepare(&output).unwrap();
    let parser = grammar.with_output(output).unwrap();
    let Err(error) = processor.process(&empty) else {
        panic!("empty input accepted");
    };

    assert!(matches!(error, Error::Output(_)));
    assert!(error.source().unwrap().is::<std::io::Error>());
    assert_eq!(calls.get(), 1);
    assert_eq!(completed.get(), 0);

    for result in [
        processor.process(&nonempty),
        parser.parse("ok"),
        processor.process(&nonempty),
    ] {
        let (Measurement(name, size), repeated) = result.unwrap();
        assert_eq!((name, size, repeated), ("length", 2, 2));
    }

    assert_eq!(calls.get(), 4);
    assert_eq!(completed.get(), 3);
}
