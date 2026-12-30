#![cfg(feature = "contracts")]

use markdown_ast::{DocumentBuilder, NodeInput, Span};
use markdown_commonmark_contracts::{Heading, Text};
use markdown_definitions::WireTypeKey;
use serde_json::{Value, json};
use traq_markdown_grammar::{Document, ParseError, Preset};
use traq_markdown_processing_service::nodes;

fn result(value: Result<Document, ParseError>) -> Value {
    match value {
        Ok(document) => json!({"Ok": encoded_document(&document)}),
        Err(error) => panic!("fixture source must parse: {error}"),
    }
}

fn encoded_document(document: &Document) -> Value {
    #[cfg(feature = "runtime")]
    {
        use traq_markdown_processing_service::binary;

        let bytes = binary::encode(document, true).unwrap();
        assert_eq!(binary::decode(&bytes).unwrap(), *document);
    }

    let encoded = nodes::codec().encode(document).unwrap();
    serde_json::from_slice(&encoded).unwrap()
}

fn actual(source: &str) -> Value {
    let parser = Preset::TraqV1.parser();

    json!({
        "block": result(parser.parse(source)),
        "inline": result(parser.parse_inline(source))
    })
}

#[test]
fn commonmark_inputs_preserve_the_v1_contract() {
    let inputs: Vec<Value> = serde_json::from_str(include_str!(
        "../../../../../../tests/fixtures/commonmark-0.31.2.json"
    ))
    .unwrap();

    let expected: Vec<Value> = serde_json::from_str(include_str!(
        "../../../../../../tests/fixtures/traq/traq-v1-commonmark.json"
    ))
    .unwrap();

    assert_eq!(inputs.len(), 652);
    assert_eq!(inputs.len(), expected.len());

    for (input, expected) in inputs.iter().zip(expected) {
        assert_eq!(input["example"], expected["example"]);

        assert_eq!(
            actual(input["markdown"].as_str().unwrap()),
            expected["expected"],
            "traQ V1, CommonMark input {}",
            input["example"]
        );
    }
}

#[test]
fn extensions_preserve_the_v1_contract() {
    let cases: Vec<Value> = serde_json::from_str(include_str!(
        "../../../../../../tests/fixtures/traq/traq-v1-extensions.json"
    ))
    .unwrap();

    assert_eq!(cases.len(), 21);

    for case in cases {
        assert_eq!(
            actual(case["source"].as_str().unwrap()),
            case["expected"],
            "traQ V1 extension: {}",
            case["name"]
        );
    }
}

#[test]
fn edited_grammar_matches_native_builder_and_shared_host_fixture() {
    use traq_markdown_grammar::{Parser, syntax::extensions, syntax_catalog};

    let fixture: Value = serde_json::from_str(include_str!(
        "../../../../../../tests/fixtures/traq/grammar-builder.json"
    ))
    .unwrap();
    let source = fixture["source"].as_str().unwrap();
    let selection =
        traq_markdown_grammar::v1().without(traq_markdown_grammar::plugins::extensions::math());
    let edited = selection.compile(syntax_catalog()).unwrap();
    let mut builder = Preset::TraqV1.builder();
    let math = builder.registration(extensions::math::plugin()).unwrap();
    builder.remove(&math).unwrap();
    let native = builder.build().unwrap();

    let parsed = Parser::new(&edited)
        .parse_inline_with_syntax(source)
        .unwrap();
    let expected = Parser::new(&native)
        .parse_inline_with_syntax(source)
        .unwrap();

    assert_eq!(parsed, expected);

    let ast: Value =
        serde_json::from_slice(&nodes::codec().encode(parsed.document()).unwrap()).unwrap();

    assert_eq!(ast["children"], fixture["children"]);

    let syntax = parsed
        .syntax_for(parsed.document().nodes().nth(1).unwrap())
        .unwrap();
    let expected = fixture["markers"].as_array().unwrap();
    assert_eq!(syntax.markers.len(), expected.len());

    for (marker, expected) in syntax.markers.iter().zip(expected) {
        use traq_markdown_grammar::{MarkerKind, SyntaxMarker};

        let SyntaxMarker::Marker { kind, spans } = marker else {
            panic!("unexpected prefix");
        };

        let tag = match kind {
            MarkerKind::Open => "open",
            MarkerKind::Close => "close",
            _ => panic!("unexpected marker"),
        };

        assert_eq!(expected["kind"], tag);
        assert_eq!(spans.len(), 1);
        assert_eq!(expected["spans"][0]["start"], spans[0].start);
        assert_eq!(expected["spans"][0]["end"], spans[0].end);
    }
}

#[test]
fn native_semantic_validation_is_applied_at_both_codec_boundaries() {
    let document = DocumentBuilder::from_nodes(
        "x".into(),
        vec![NodeInput::leaf(
            Span { start: 0, end: 1 },
            Heading { level: 7 },
        )],
    );

    assert!(document.finish().is_err());

    let json = serde_json::json!({"source":"x", "children":[{
        "kind":Heading::wire_key(),"span":{"start":0,"end":1},"data":{"level":7}
    }]});

    assert!(
        nodes::codec()
            .decode(&serde_json::to_vec(&json).unwrap())
            .is_err()
    );

    let child = NodeInput::leaf(Span { start: 0, end: 1 }, Text { value: "x".into() });

    let document = DocumentBuilder::from_nodes(
        "x".into(),
        vec![NodeInput::new(
            Span { start: 0, end: 1 },
            Text { value: "x".into() },
            vec![child],
        )],
    );

    assert!(document.finish().is_err());
}
