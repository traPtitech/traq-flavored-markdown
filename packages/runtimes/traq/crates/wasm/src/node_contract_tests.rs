use crate::nodes;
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
fn exported_types_cover_public_fixtures_and_roundtrip_the_native_tree() {
    let metadata = crate::node_metadata::export().unwrap().nodes;

    let payloads: usize = traq_markdown_grammar::feature_contracts()
        .map(|feature| feature.payloads.len())
        .sum();

    assert_eq!(metadata.len(), payloads);
    let commonmark = traq_markdown_grammar::Preset::CommonMark.parser();
    let traq = traq_markdown_grammar::Preset::TraqV1.parser();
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
                let bytes =
                    traq_markdown_processing_service::binary::encode(&document, true).unwrap();
                assert_eq!(
                    traq_markdown_processing_service::binary::decode(&bytes).unwrap(),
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
