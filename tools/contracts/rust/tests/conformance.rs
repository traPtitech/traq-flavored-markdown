use markdown_ast::{NodeData, NodeRole, NodeStructure};
use markdown_contract_export::{ContractSchema, NodeExporter, Result};
use schemars::{JsonSchema, generate::Contract};
use serde::{Deserialize, Deserializer, Serialize, de::Error};
use serde_json::{Value, json};
use std::{fs, path::Path};

const MAX_SAMPLES: usize = 2;
const MAX_SAMPLE: u8 = 200;
const MAX_TITLE: usize = 2;

#[derive(Clone, Debug, PartialEq, Deserialize, Serialize, JsonSchema)]
#[serde(deny_unknown_fields)]
struct Settings {
    action: Action,
    #[serde(default = "enabled")]
    enabled: bool,
    #[serde(default)]
    mode: Mode,
    #[serde(default = "label")]
    label: Option<String>,
    #[serde(default = "samples", deserialize_with = "read_samples")]
    #[schemars(with = "Vec<u8>", length(max = MAX_SAMPLES), inner(range(max = MAX_SAMPLE)))]
    samples: Vec<u8>,
}

fn enabled() -> bool {
    true
}

fn label() -> Option<String> {
    Some("auto".into())
}

fn samples() -> Vec<u8> {
    vec![7]
}

fn read_samples<'de, D: Deserializer<'de>>(
    deserializer: D,
) -> std::result::Result<Vec<u8>, D::Error> {
    let samples = Vec::<u8>::deserialize(deserializer)?;
    if samples.len() > MAX_SAMPLES || samples.iter().any(|&value| value > MAX_SAMPLE) {
        return Err(D::Error::custom("invalid samples"));
    }

    Ok(samples)
}

#[derive(Clone, Debug, Default, PartialEq, Deserialize, Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
enum Mode {
    #[default]
    Constructor,
    ToString,
}

#[derive(Clone, Debug, PartialEq, Deserialize, Serialize, JsonSchema)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
enum Action {
    Select {
        id: u32,
    },
    Rename {
        #[serde(deserialize_with = "read_title")]
        #[schemars(with = "String", length(min = 1, max = MAX_TITLE))]
        title: String,
    },
}

fn read_title<'de, D: Deserializer<'de>>(deserializer: D) -> std::result::Result<String, D::Error> {
    let title = String::deserialize(deserializer)?;
    if title.is_empty() || title.chars().count() > MAX_TITLE {
        return Err(D::Error::custom("invalid title length"));
    }

    Ok(title)
}

impl NodeData for Settings {
    fn structure() -> &'static NodeStructure {
        static STRUCTURE: NodeStructure = NodeStructure::leaf(NodeRole::Opaque);
        &STRUCTURE
    }

    fn payload_bytes(&self) -> usize {
        serde_json::to_vec(self).unwrap().len()
    }
}

#[derive(Deserialize)]
struct Case {
    name: String,
    input: Value,
    expected: Option<Value>,
}

#[test]
fn serde_matches_shared_cases() -> Result<()> {
    let cases = include_str!("../../../../tests/fixtures/contract-bindings.json");

    for case in serde_json::from_str::<Vec<Case>>(cases)? {
        let decoded = serde_json::from_value::<Settings>(case.input);
        let Some(expected) = case.expected else {
            assert!(decoded.is_err(), "{}: {decoded:?}", case.name);
            continue;
        };

        let settings = decoded.unwrap_or_else(|err| panic!("{}: {err}", case.name));
        assert_eq!(serde_json::to_value(&settings)?, expected, "{}", case.name);
        assert_eq!(
            serde_json::from_value::<Settings>(expected)?,
            settings,
            "{}",
            case.name
        );
    }

    Ok(())
}

#[test]
fn exported_contract_matches_host_fixture() -> Result<()> {
    let request = ContractSchema::of::<Settings>(Contract::Deserialize, "$.request", None)?;
    let mut exporter = NodeExporter::default();
    exporter.register::<Settings>("example", "example.settings")?;

    let contract = json!({
        "request": request,
        "document": exporter.finish()?.resolve()?,
    });

    let path =
        Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../tests/fixtures/contract-schema.json");

    if std::env::var("UPDATE_CONTRACT_FIXTURE").as_deref() == Ok("1") {
        fs::write(&path, serde_json::to_string_pretty(&contract)? + "\n")?;
    }

    let fixture: Value = serde_json::from_slice(&fs::read(path)?)?;
    assert_eq!(
        fixture, contract,
        "Regenerate with UPDATE_CONTRACT_FIXTURE=1"
    );

    Ok(())
}
