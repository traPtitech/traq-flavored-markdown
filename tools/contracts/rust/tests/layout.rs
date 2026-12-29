use markdown_ast::{NodeData, NodeRole, NodeStructure};
use markdown_contract_export::{ContractSchema, NodeContract, NodeExporter, NodeManifest, Result};
use markdown_runtime_frame::Layout;
use schemars::JsonSchema;
use serde_json::{Value, json};

#[derive(Clone, Debug, PartialEq, JsonSchema)]
#[serde(deny_unknown_fields)]
struct Example {}

impl NodeData for Example {
    fn structure() -> &'static NodeStructure {
        static STRUCTURE: NodeStructure = NodeStructure::leaf(NodeRole::Opaque);
        &STRUCTURE
    }

    fn payload_bytes(&self) -> usize {
        0
    }
}

fn node(schema: Value) -> Result<NodeContract> {
    let mut exporter = NodeExporter::default();
    exporter.register::<Example>("test", "example").unwrap();
    let mut node = exporter.finish().unwrap().nodes.remove("example").unwrap();
    node.schema = ContractSchema::from_schema(&schema, "$.nodes.example.schema", Some("Example"))?;
    Ok(node)
}

fn manifest(schema: Value) -> Result<NodeManifest> {
    Ok(NodeManifest {
        nodes: [("example".into(), node(schema)?)].into(),
    })
}

fn invalid(schema: Value, reason: &str) {
    let message = manifest(schema)
        .and_then(NodeManifest::resolve)
        .unwrap_err()
        .to_string();
    assert!(message.contains("$.nodes.example.schema"), "{message}");
    assert!(
        message.contains(reason),
        "{message} should include {reason}"
    );
}

fn choice(name: &str, value: &str) -> Value {
    json!({
        "type": "object",
        "additionalProperties": false,
        "required": [name],
        "properties": {(name): {"const": value}}
    })
}

#[test]
fn rejects_empty_kind_names_before_assigning_ids() {
    let nodes = [("".into(), node(json!({"type": "boolean"})).unwrap())].into();
    let error = NodeManifest { nodes }.resolve().unwrap_err().to_string();
    assert!(error.contains("empty binary kind name"));
}

#[test]
fn rejects_empty_binary_field_names() {
    invalid(
        json!({
            "type": "object", "additionalProperties": false,
            "required": [""], "properties": {"": {"type": "string"}}
        }),
        "empty binary field name",
    );
}

#[test]
fn layout_depth_counts_values_but_not_references() {
    let mut shape = json!({"$ref": "#/$defs/Value"});

    for _ in 1..32 {
        shape = json!({"type": "array", "items": shape});
    }

    let schema = |mut root: Value| {
        root["$defs"] = json!({"Value": {"type": "string"}});
        root
    };

    manifest(schema(shape.clone())).unwrap().resolve().unwrap();
    invalid(
        schema(json!({"type": "array", "items": shape})),
        "binary layout depth",
    );
}

#[test]
fn kind_field_enum_and_choice_indices_follow_utf16_code_units() {
    let first = "😀";
    let last = "\u{e000}";
    assert!(first > last);

    let schema = json!({
        "type": "object",
        "additionalProperties": false,
        "required": [last, first],
        "properties": {
            (last): {"oneOf": [choice("kind", last), choice("kind", first)]},
            (first): {"type": "string", "enum": [last, first]}
        }
    });
    let manifest = NodeManifest {
        nodes: [
            (last.into(), node(schema.clone()).unwrap()),
            (first.into(), node(schema).unwrap()),
        ]
        .into(),
    };
    let resolved = manifest.resolve().unwrap();
    let payload = json!({"object": [
        [first, {"variants": [first, last]}],
        [last, {"choice": [
            {"object": [["kind", {"literal": first}]]},
            {"object": [["kind", {"literal": last}]]}
        ]}]
    ]});

    let serialized = serde_json::to_value(&resolved).unwrap();
    assert_eq!(
        serialized["payloadLayout"],
        json!([[first, payload], [last, payload]])
    );
    let decoded: Vec<(String, Layout)> =
        serde_json::from_value(serialized["payloadLayout"].clone()).unwrap();
    assert_eq!(decoded, resolved.payload_layout());
}

#[test]
fn resolves_local_aliases_arrays_and_both_nullable_forms() {
    let schema = json!({
        "type": "object",
        "additionalProperties": false,
        "required": ["label", "items", "enabled", "count", "level"],
        "properties": {
            "items": {"type": "array", "items": {"anyOf": [{"type": "null"}, {"$ref": "#/$defs/Item"}]}},
            "label": {"type": ["string", "null"], "maxLength": 15},
            "level": {"$ref": "#/$defs/Level"},
            "enabled": {"type": "boolean"},
            "count": {"type": "integer", "format": "uint32", "maximum": 4294967295u32}
        },
        "$defs": {
            "Item": {"$ref": "#/$defs/Level"},
            "Level": {"type": "number", "format": "double", "minimum": -1.5}
        }
    });

    let resolved = manifest(schema).unwrap().resolve().unwrap();
    assert_eq!(
        serde_json::to_value(&resolved.payload_layout()[0].1).unwrap(),
        json!({"object": [
            ["count", "uint"],
            ["enabled", "boolean"],
            ["items", {"array": {"nullable": "float"}}],
            ["label", {"nullable": "string"}],
            ["level", "float"]
        ]})
    );
}

#[test]
fn validates_references_and_shared_contract_names_before_expansion() {
    invalid(json!({"$ref": "#/$defs/Missing"}), "unresolved reference");
    invalid(json!({"$ref": "other.json"}), "local reference");
    invalid(
        json!({
            "$ref": "#/$defs/Item",
            "$defs": {
                "Item": {"type": "array", "items": {"$ref": "#/$defs/Back"}},
                "Back": {"anyOf": [{"$ref": "#/$defs/Item"}, {"type": "null"}]}
            }
        }),
        "recursive reference",
    );

    let mut definitions = manifest(json!({"type": "string"})).unwrap();
    definitions
        .nodes
        .insert("another".into(), node(json!({"type": "boolean"})).unwrap());
    let error = definitions.resolve().unwrap_err().to_string();
    assert!(error.contains("conflicting contract Example"));
}

#[test]
fn rejects_unrepresentable_and_ambiguous_choices() {
    let plain = choice("kind", "plain");
    let mut ambiguous = choice("kind", "other");
    ambiguous["properties"]["type"] = json!({"const": "extra"});
    ambiguous["required"] = json!(["type", "kind"]);

    for alternatives in [
        json!([plain]),
        json!([plain, plain]),
        json!([plain, ambiguous]),
        json!([plain, choice("type", "other")]),
        json!([plain, choice("kind", "")]),
        json!([choice("Kind", "a"), choice("Kind", "b")]),
    ] {
        invalid(json!({"oneOf": alternatives}), "oneOf");
    }
}

#[test]
fn rejects_optional_fields_unknown_constraints_and_out_of_range_values() {
    invalid(
        json!({
            "type": "object", "additionalProperties": false, "properties": {"optional": {"type": "string"}}
        }),
        "optional binary field",
    );
    invalid(json!({"type": "object"}), "unknown properties");
    invalid(json!({"type": ["boolean", "string"]}), "nullable");
    invalid(json!({"type": "integer", "format": "int32"}), "format");
    invalid(
        json!({"type": "integer", "format": "uint8", "maximum": 256}),
        "maximum",
    );
    invalid(
        json!({"type": "number", "minimum": 2, "maximum": 1}),
        "minimum",
    );
    invalid(json!({"type": "string", "minLength": -1}), "minLength");
    invalid(json!({"type": "string", "pattern": ".*"}), "pattern");
    invalid(json!({"type": "string", "enum": []}), "enum");
    invalid(
        json!({"type": "array", "items": {"type": "boolean"}, "maxItems": 0.5}),
        "maxItems",
    );
}
