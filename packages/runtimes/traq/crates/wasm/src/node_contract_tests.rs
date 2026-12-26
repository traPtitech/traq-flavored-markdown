use crate::nodes;
use markdown_ast::{DocumentBuilder, NodeInput, Span};
use markdown_commonmark_contracts::{Heading, Text};
use markdown_definitions::WireTypeKey;
use serde_json::Value;

#[test]
fn exported_contracts_preserve_local_definitions_and_operation_directions() {
    use markdown_contract_export::ExportContract;
    use serde_json::json;

    let parser = crate::parser_contract().unwrap();
    parser.validate().unwrap();
    let artifact = crate::artifact_contract().unwrap();
    artifact.validate().unwrap();
    let parser = serde_json::to_value(parser).unwrap();
    let artifact = serde_json::to_value(artifact).unwrap();

    assert_eq!(parser["abi"]["error"], artifact["abi"]["error"]);
    assert_eq!(
        parser["grammarCatalog"],
        artifact["grammarCatalog"]["schema"]
    );
    assert_eq!(artifact["abi"]["error"]["name"], "Error");
    assert_eq!(
        artifact["grammarCatalog"]["schema"]["name"],
        "GrammarCatalog"
    );
    assert_eq!(artifact["processing"]["Text"]["name"], "Text");
    assert_eq!(
        artifact["processing"]["Text"]["directions"],
        json!(["response"])
    );
    assert_eq!(
        parser["schemas"]["GrammarConfiguration"]["directions"],
        json!(["request"])
    );
    assert!(artifact.get("directions").is_none());

    for (name, schema) in parser["schemas"].as_object().unwrap() {
        assert_eq!(schema, &artifact["processing"][name]);
    }
    for node in artifact["nodes"].as_object().unwrap().values() {
        let schema = &node["schema"];
        assert!(schema["definitions"].is_array());
        assert!(schema["shape"]["kind"].is_string());
        assert!(schema.get("directions").is_none());
    }
}

#[test]
fn edited_grammar_matches_native_builder_and_shared_host_fixture() {
    use traq_markdown_grammar::{Parser, bindings::syntax_catalog, presets, syntax::extensions};

    let fixture: Value = serde_json::from_str(include_str!(
        "../../../../../../tests/fixtures/traq/grammar-builder.json"
    ))
    .unwrap();
    let source = fixture["source"].as_str().unwrap();
    let mut selection = traq_markdown_features::GrammarProfile::TraqV1
        .recipe()
        .clone();
    selection
        .plugins
        .retain(|item| item.plugin != "extensions/math");
    let edited = selection.compile(syntax_catalog()).unwrap();
    let mut builder = presets::traq::v1::builder();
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
fn exported_types_cover_public_fixtures_and_roundtrip_the_native_tree() {
    let metadata = crate::node_metadata::export().unwrap().nodes;

    let payloads: usize = traq_markdown_features::all()
        .iter()
        .map(|feature| feature.contract.payloads.len())
        .sum();

    assert_eq!(metadata.len(), payloads);
    let commonmark = traq_markdown_grammar::presets::commonmark::parser();
    let traq = traq_markdown_grammar::presets::traq::v1::parser();
    let mut count = 0;

    for (file, parser, directory) in [
        (
            "commonmark-0.31.2.json",
            &commonmark,
            "../../../../../tests/fixtures",
        ),
        (
            "traq-v1-extensions.json",
            &traq,
            "../../../../../tests/fixtures/traq",
        ),
    ] {
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join(directory)
            .join(file);

        let cases: Vec<Value> = serde_json::from_slice(&std::fs::read(path).unwrap()).unwrap();

        for case in cases {
            let document = parser
                .parse(
                    case["markdown"]
                        .as_str()
                        .or_else(|| case["source"].as_str())
                        .unwrap(),
                )
                .unwrap();

            #[cfg(feature = "runtime")]
            {
                let bytes = traq_markdown_wire::binary::encode(&document, true).unwrap();
                assert_eq!(
                    traq_markdown_wire::binary::decode(&bytes).unwrap(),
                    document
                );
            }

            let json = nodes::codec().encode(&document).unwrap();

            assert_eq!(nodes::codec().decode(&json).unwrap(), document);
            let value: Value = serde_json::from_slice(&json).unwrap();
            let mut pending: Vec<_> = value["children"].as_array().unwrap().iter().collect();

            while let Some(node) = pending.pop() {
                assert!(metadata.contains_key(node["kind"].as_str().unwrap()));
                assert!(node["data"].is_object());
                assert!(node.get("name").is_none());

                if let Some(children) = node["children"].as_array() {
                    pending.extend(children);
                }
            }

            count += 1;
        }
    }

    assert_eq!(count, 673);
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
