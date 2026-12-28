use markdown_contract_export::{
    AbiContract, ArtifactContract, ContractSchema, CoreContract, Direction, ExportContract,
    GrammarCatalogContract, Input, NodeManifest, Output, ParseModes, ParserContract, Provenance,
    WasmExport, WasmType, write,
};
use serde_json::{Value, json};
use std::collections::BTreeMap;

fn named(name: &str, schema: Value) -> ContractSchema {
    ContractSchema::from_schema(&schema, "$", Some(name)).unwrap()
}

fn example_parser() -> ParserContract {
    let operation = WasmExport::new("project", &[], &[WasmType::I32])
        .operation(Input::Json, Output::Processing)
        .request_schema("Request")
        .projection("plainText", None, "Text");

    let abi = AbiContract::buffered(
        ParseModes {
            document: 0,
            inline: 1,
        },
        named("Error", json!({"type": "string"})),
        [],
        [("project", operation)],
    )
    .unwrap();

    let mut parser = ParserContract::new(
        abi,
        named(
            "Grammar",
            json!({"type": "object", "additionalProperties":false}),
        ),
    );
    parser.request::<String>("Request").unwrap();
    parser.response::<String>("Text").unwrap();
    parser
}

fn helper_request() -> Value {
    json!({
        "type": "object",
        "additionalProperties": false,
        "properties": {"items": {"type": "array", "items": {"$ref": "#/$defs/Item"}}},
        "$defs": {
            "Item": {"anyOf": [{"$ref": "#/$defs/Helper"}, {"type": "null"}]},
            "Helper": {"type": "string"}
        }
    })
}

fn invalid(contract: &impl ExportContract, expected: &str) {
    let message = contract.validate().unwrap_err().to_string();
    assert!(
        message.contains(expected),
        "{message} should include {expected}"
    );
}

#[test]
fn registering_a_duplicate_does_not_replace_the_direction_or_schema() {
    let mut parser = example_parser();
    let before = serde_json::to_value(&parser).unwrap();

    assert!(parser.request::<bool>("Text").is_err());
    assert!(parser.response::<bool>("Text").is_err());
    assert_eq!(serde_json::to_value(&parser).unwrap(), before);
    parser.validate().unwrap();
}

#[test]
fn a_shared_root_requires_matching_declarations_and_reaches_both_directions() {
    let mut parser = example_parser();
    parser.request::<String>("Text").unwrap();
    invalid(&parser, "$.schemas.Text: unreachable Request");

    let mut operation = WasmExport::new("consume", &[], &[WasmType::I32])
        .operation(Input::Json, Output::Text)
        .request_schema("Text");
    operation.response_schema = Some("Text".into());
    parser.abi = parser
        .abi
        .with_operations([("consume", operation)])
        .unwrap();
    parser.validate().unwrap();

    let output = serde_json::to_value(&parser).unwrap();
    assert!(output.get("directions").is_none());
    assert_eq!(
        output["schemas"]["Text"],
        json!({
            "name": "Text",
            "shape": {"kind":"string"},
            "definitions": [],
            "directions": ["request", "response"]
        })
    );
    assert!(output["abi"]["error"].get("directions").is_none());
    assert!(output["grammarCatalog"].get("directions").is_none());
    assert!(parser.request::<String>("Text").is_err());
    assert!(parser.response::<String>("Text").is_err());
    assert_eq!(serde_json::to_value(&parser).unwrap(), output);
}

#[test]
fn shared_helpers_inherit_both_directions_from_distinct_roots() {
    let mut parser = example_parser();
    parser.schemas.get_mut("Request").unwrap().schema = named("Request", helper_request());
    parser.schemas.get_mut("Text").unwrap().schema = named("Text", helper_request());
    parser.validate().unwrap();

    parser.request::<String>("Helper").unwrap();
    invalid(&parser, "$.schemas.Helper.directions");
    parser.response::<String>("Helper").unwrap();
    parser.validate().unwrap();

    let mut mismatch = helper_request();
    mismatch["$defs"]["Helper"]["description"] = json!("A different declaration");
    parser.schemas.get_mut("Text").unwrap().schema = named("Text", mismatch);
    invalid(&parser, "conflicting contract Helper");
}

#[test]
fn registration_selects_the_wire_direction_for_schemars() {
    #[derive(schemars::JsonSchema, serde::Serialize)]
    enum Payload {
        #[serde(rename(deserialize = "input", serialize = "output"))]
        Value,
    }

    let mut parser = example_parser();
    parser.request::<Payload>("Input").unwrap();
    parser.response::<Payload>("Output").unwrap();
    let conflict = parser.response::<Payload>("Input").unwrap_err().to_string();
    assert!(conflict.contains("conflicting contract Input"));

    let output = serde_json::to_value(&parser).unwrap();
    assert_eq!(
        output["schemas"]["Input"]["shape"]["values"],
        json!(["input"])
    );
    assert_eq!(
        output["schemas"]["Output"]["shape"]["values"],
        json!([Payload::Value])
    );
}

#[test]
fn exported_parent_names_are_resolved_after_registration_and_sorted() {
    use markdown_contract_export::NodeExporter;
    use markdown_extensions_contracts::{Cell, HeaderRow, Row, Table};

    let mut missing = NodeExporter::default();
    missing.register::<Cell>("group", "cell").unwrap();
    assert!(missing.finish().is_err());

    let mut exporter = NodeExporter::default();
    exporter.register::<Cell>("group", "cell").unwrap();
    exporter.register::<Row>("group", "row").unwrap();
    exporter.register::<HeaderRow>("group", "header").unwrap();
    exporter.register::<Table>("group", "table").unwrap();

    let manifest = serde_json::to_value(exporter.finish().unwrap()).unwrap();
    let nodes = &manifest["nodes"];
    assert_eq!(
        nodes["cell"]["structure"]["parents"],
        json!(["header", "row"])
    );
    assert_eq!(nodes["row"]["structure"]["parents"], json!(["table"]));
    assert_eq!(nodes["header"]["structure"]["parents"], json!(["table"]));
    assert!(nodes["table"]["structure"].get("parents").is_none());
}

#[test]
fn node_payload_names_are_local_to_their_plugin_group() {
    use markdown_commonmark_contracts::{Softbreak, Text};
    use markdown_contract_export::NodeExporter;

    let mut exporter = NodeExporter::default();
    exporter.register::<Text>("first", "first.text").unwrap();
    exporter
        .register::<Softbreak>("second", "second.break")
        .unwrap();

    let mut manifest = exporter.finish().unwrap();
    manifest.nodes.get_mut("second.break").unwrap().schema = named(
        "Text",
        json!({"type":"object","additionalProperties":false}),
    );
    manifest.validate().unwrap();

    manifest.nodes.get_mut("second.break").unwrap().group = "first".into();
    invalid(&manifest, "conflicting contract Text");
}

#[test]
fn follows_transitive_references_but_not_unused_definitions_or_defaults() {
    let mut parser = example_parser();
    parser.request::<String>("Helper").unwrap();
    parser.schemas.get_mut("Request").unwrap().schema = named("Request", helper_request());
    parser.validate().unwrap();

    let mut schema = helper_request();
    schema["properties"] = json!({});
    schema["default"] = json!({"$ref": "#/$defs/Helper"});
    parser.schemas.get_mut("Request").unwrap().schema = named("Request", schema);

    invalid(&parser, "$.schemas.Helper: unreachable");
}

#[test]
fn checks_helpers_against_both_their_local_definition_and_registered_direction() {
    let mut parser = example_parser();
    parser.response::<String>("Helper").unwrap();
    parser.schemas.get_mut("Request").unwrap().schema = named("Request", helper_request());
    invalid(&parser, "$.schemas.Helper.directions");

    let mut schema = helper_request();
    schema["$defs"]["Helper"] = json!({"type": "boolean"});
    parser.schemas.get_mut("Request").unwrap().schema = named("Request", schema);
    invalid(&parser, "conflicting contract Helper");
}

#[test]
fn local_definitions_cannot_be_satisfied_by_other_roots() {
    let mut request = helper_request();
    request["$defs"].as_object_mut().unwrap().remove("Helper");
    let error =
        ContractSchema::from_schema(&request, "$.schemas.Request", Some("Request")).unwrap_err();
    assert!(error.to_string().contains("unresolved reference to Helper"));
}

#[test]
fn rejects_nonlocal_and_recursive_references_even_in_unused_definitions() {
    let external = json!({"$ref": "other.json#/$defs/Other"});
    let error = ContractSchema::from_schema(&external, "$.abi.error", Some("Error")).unwrap_err();
    assert!(
        error
            .to_string()
            .contains("$.abi.error.$ref: expected a local reference")
    );

    let recursive = json!({"type": "string", "$defs": {
        "A": {"oneOf": [{"$ref": "#/$defs/B"}, {"type": "null"}]},
        "B": {"$ref": "#/$defs/A"}
    }});
    let error =
        ContractSchema::from_schema(&recursive, "$.grammarCatalog", Some("Grammar")).unwrap_err();
    assert!(error.to_string().contains("recursive reference to A"));
}

#[test]
fn names_share_a_namespace_within_a_module_only() {
    let mut parser = example_parser();
    let catalog = json!({"type": "string", "$defs": {"Text": {"type": "boolean"}}});
    parser.grammar_catalog = named("Grammar", catalog.clone());
    parser.validate().unwrap();

    parser.schemas.get_mut("Request").unwrap().schema = named("Request", catalog);
    invalid(&parser, "conflicting contract Text");

    let invalid_name = json!({"type":"string", "$defs": {"bad-name": {"type": "boolean"}}});
    let error = ContractSchema::from_schema(&invalid_name, "$.schemas.Request", Some("Request"))
        .unwrap_err();
    assert!(error.to_string().contains("invalid contract name"));
}

#[test]
fn validates_schema_keys_and_operation_bindings_with_manifest_paths() {
    let mut parser = example_parser();
    parser.schemas.get_mut("Text").unwrap().directions.clear();
    invalid(&parser, "$.schemas.Text.directions");

    parser
        .schemas
        .get_mut("Text")
        .unwrap()
        .directions
        .insert(Direction::Request);
    invalid(
        &parser,
        "$.abi.operations.project.projections.plainText.result",
    );

    parser.schemas.get_mut("Text").unwrap().directions = [Direction::Response].into();
    parser.schemas.get_mut("Request").unwrap().directions = [Direction::Response].into();
    invalid(&parser, "$.abi.operations.project.requestSchema");

    parser.schemas.get_mut("Request").unwrap().directions = [Direction::Request].into();
    let operation = parser.abi.operations.get_mut("project").unwrap();
    operation.response_schema = Some("Unknown".into());
    invalid(&parser, "$.abi.operations.project.responseSchema");
}

#[test]
fn validates_operation_exports_and_configuration_flags() {
    let mut parser = example_parser();
    parser
        .abi
        .operations
        .get_mut("project")
        .unwrap()
        .configuration = true;
    invalid(&parser, "$.abi.operations.project.configuration");

    let mut parser = example_parser();
    parser
        .abi
        .exports
        .get_mut("project")
        .unwrap()
        .results
        .clear();
    invalid(&parser, "$.abi.operations.project.export");

    parser.abi.exports.clear();
    invalid(&parser, "missing export project");
}

fn example_artifact(parser: ParserContract) -> ArtifactContract<(), ()> {
    ArtifactContract {
        document_format: parser.document_format,
        source_text: (),
        processing_operations: vec!["project"],
        processing_limits: Default::default(),
        contract_id: "example".into(),
        provenance: Provenance {
            source_fingerprint: "development".into(),
        },
        abi: parser.abi,
        processing: parser.schemas,
        grammar_catalog: GrammarCatalogContract {
            schema: parser.grammar_catalog,
            value: json!({}),
        },
        limits: (),
        payloads: NodeManifest {
            nodes: BTreeMap::new(),
        }
        .resolve()
        .unwrap(),
    }
}

#[test]
fn all_document_contracts_export_the_same_ordered_frame() {
    let core = serde_json::to_value(CoreContract::default()).unwrap();
    let format = &core["documentFormat"];
    let parser = example_parser();
    let parser_contract = serde_json::to_value(&parser).unwrap();
    let artifact = serde_json::to_value(example_artifact(parser)).unwrap();

    assert_eq!(&parser_contract["documentFormat"], format);
    assert_eq!(&artifact["documentFormat"], format);
    assert_eq!(format["magic"], "TFMB");
    assert_eq!(format["replyMagic"], "TFMR");
    assert_eq!(format["externalSource"], u32::MAX);
    assert_eq!(
        format["record"].as_array().unwrap().last().unwrap(),
        &json!(["offset", 32])
    );
    assert_eq!(
        format["markers"][markdown_runtime_frame::Marker::Prefix as usize],
        "prefix"
    );
}

#[test]
fn artifact_requires_distinct_registered_processing_operations() {
    let mut artifact = example_artifact(example_parser());

    artifact.validate().unwrap();
    artifact.processing_operations.push("project");
    invalid(&artifact, "$.processingOperations[1]");

    artifact.processing_operations = vec!["unknown"];
    invalid(&artifact, "$.processingOperations[0]");
}

#[test]
fn rejects_invalid_limits_before_opening_the_output_directory() {
    let mut core = CoreContract::default();
    core.limits.depth = 0;

    let directory = std::env::temp_dir().join(format!("invalid-contract-{}", std::process::id()));
    let error = write(&directory, &core).unwrap_err().to_string();
    assert!(error.contains("$.limits.depth"));
    assert!(!directory.exists());
}
