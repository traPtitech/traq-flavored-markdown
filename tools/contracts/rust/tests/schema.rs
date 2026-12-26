use markdown_contract_export::ContractSchema;
use serde_json::{Value, json};

fn resolved(schema: Value) -> Value {
    let schema = ContractSchema::from_schema(&schema, "$.contract", None).unwrap();
    serde_json::to_value(schema).unwrap()
}

#[test]
fn preserves_names_descriptions_bounds_and_explicit_null_defaults() {
    let schema = resolved(json!({
        "title": "Example",
        "description": "A contract",
        "type": "object",
        "additionalProperties": false,
        "properties": {
            "count": {"type": "integer", "format": "uint16", "minimum": 2, "maximum": 500},
            "items": {"type": "array", "items": {"type": "number", "minimum": -0.5, "maximum": 1.25}, "minItems": 1, "maxItems": 9, "default": []},
            "label": {"description": "A label", "type": ["null", "string"], "minLength": 1, "maxLength": 22, "default": null}
        },
        "required": ["count"]
    }));

    assert_eq!(
        schema,
        json!({
            "name": "Example",
            "description": "A contract",
            "shape": {"kind":"object", "fields":[
                {"name":"count","required":true,"shape":{"kind":"integer","format":"uint16","min":2,"max":500}},
                {"name":"items","required":false,"shape":{"kind":"array","items":{"kind":"number","min":-0.5,"max":1.25},"minItems":1,"maxItems":9},"default":[]},
                {"name":"label","required":false,"shape":{"kind":"nullable","inner":{"kind":"string","minLength":1,"maxLength":22}},"description":"A label","default":null}
            ]},
            "definitions":[]
        })
    );
}

#[test]
fn references_preserve_declaration_order_and_resolve_tagged_aliases() {
    let schema = resolved(json!({
        "title":"Event",
        "oneOf": [{"$ref":"#/$defs/Second"}, {"$ref":"#/$defs/First"}],
        "$defs": {
            "First": {
                "type":"object","additionalProperties":false,
                "properties":{"kind":{"$ref":"#/$defs/Tag"}},
                "required":["kind"]
            },
            "Second": {
                "type":"object","additionalProperties":false,
                "properties":{"kind":{"const":"second"}},
                "required":["kind"]
            },
            "Tag":{"description":"First tag","const":"first"}
        }
    }));

    assert_eq!(
        schema["shape"],
        json!({
            "kind":"union",
            "variants":[{"kind":"reference","name":"Second"},{"kind":"reference","name":"First"}],
            "discriminator":"kind"
        })
    );
    let definitions = schema["definitions"].as_array().unwrap();
    assert_eq!(definitions.len(), 3);
    assert_eq!(definitions[0]["name"], "First");
    assert_eq!(definitions[1]["name"], "Second");
    assert_eq!(
        definitions[2],
        json!({"name":"Tag","shape":{"kind":"literal","value":"first"},"description":"First tag"})
    );
    assert_eq!(
        definitions[0]["shape"]["fields"][0]["shape"],
        json!({"kind":"reference","name":"Tag"})
    );
}

#[test]
fn folding_a_definition_into_its_root_preserves_other_references_to_it() {
    let schema = resolved(json!({
        "title":"Root", "$ref":"#/$defs/Root",
        "$defs":{
            "Root":{"type":"integer","format":"uint8"},
            "Alias":{"$ref":"#/$defs/Root"}
        }
    }));

    assert_eq!(
        schema,
        json!({
            "name":"Root","shape":{"kind":"integer","format":"uint8","min":0,"max":255},
            "definitions":[{"name":"Alias","shape":{"kind":"reference","name":"Root"}}]
        })
    );
}

#[test]
fn rejects_duplicate_enum_members_and_required_names_at_their_second_index() {
    for (schema, location) in [
        (
            json!({"type":"string","enum":["first","last","first"]}),
            "enum[2]",
        ),
        (
            json!({
                "type":"object",
                "additionalProperties":false,
                "properties":{"field":{"type":"string"}},
                "required":["field","field"]
            }),
            "required[1]",
        ),
    ] {
        let error = ContractSchema::from_schema(&schema, "$.contract", Some("Root"))
            .unwrap_err()
            .to_string();

        assert!(
            error.contains(&format!("$.contract.{location}: duplicate value")),
            "{error}"
        );
    }
}

#[test]
fn lengths_support_the_full_javascript_safe_integer_range() {
    const SAFE: u64 = (1 << 53) - 1;

    let schema = resolved(json!({
        "title":"Collection",
        "type":"array",
        "minItems":0,
        "maxItems":SAFE,
        "items":{"type":"string","minLength":0,"maxLength":SAFE}
    }));

    assert_eq!(schema["shape"]["maxItems"], SAFE);
    assert_eq!(schema["shape"]["items"]["maxLength"], SAFE);

    let oversized = json!({"type":"array", "items":{"type":"string"}, "maxItems":SAFE + 1});
    let error = ContractSchema::from_schema(&oversized, "$.contract", Some("Root")).unwrap_err();
    assert!(error.to_string().contains("$.contract.maxItems"));
}

#[test]
fn nullable_literals_and_enums_require_an_explicit_null_alternative() {
    for (keyword, value, expected) in [
        ("const", json!("a"), json!({"kind":"literal","value":"a"})),
        ("enum", json!(["a"]), json!({"kind":"enum","values":["a"]})),
    ] {
        let combined = json!({"type":["string","null"], (keyword):value});
        let error = ContractSchema::from_schema(&combined, "$.contract", Some("Root"))
            .unwrap_err()
            .to_string();

        assert!(error.contains(&format!("$.contract.{keyword}")), "{error}");

        let schema = resolved(json!({
            "title":"Root",
            "anyOf":[{"type":"string", (keyword):value}, {"type":"null"}]
        }));

        assert_eq!(schema["shape"], json!({"kind":"nullable","inner":expected}));
    }
}

#[test]
fn schema_resolution_checks_unreachable_definitions_and_combined_constraints() {
    for (schema, path) in [
        (
            json!({"type":"boolean", "$defs":{"Unused":{"type":"string","pattern":"x"}}}),
            ".pattern",
        ),
        (
            json!({"type":"array","items":{"type":"boolean"},"minItems":3,"maxItems":2}),
            "minItems",
        ),
        (
            json!({"type":"integer","format":"uint32","maximum":4294967296u64}),
            "maximum",
        ),
        (
            json!({"type":"string","maxLength":9007199254740992u64}),
            "maxLength",
        ),
        (
            json!({"type":"object","additionalProperties":false,"required":["missing"]}),
            ".required",
        ),
        (json!({"type":"boolean","description":1}), ".description"),
        (
            json!({"anyOf":[{"type":"null","const":null},{"type":"string"}]}),
            ".const",
        ),
        (
            json!({"oneOf":[
                {"type":"object","additionalProperties":false,"properties":{"kind":{"const":"a"}}},
                {"type":"object","additionalProperties":false,"required":["kind"],"properties":{"kind":{"const":"b"}}}
            ]}),
            ".oneOf[0]",
        ),
    ] {
        let error = ContractSchema::from_schema(&schema, "$.contract", Some("Root"))
            .unwrap_err()
            .to_string();
        assert!(error.contains(path), "{error} should include {path}");
    }
}
