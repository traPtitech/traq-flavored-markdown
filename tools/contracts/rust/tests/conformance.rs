use markdown_ast::{NodeData, NodeRole, NodeStructure};
use markdown_contract_export::{ContractSchema, NodeExporter, ResolvedNodes, Result};
use markdown_runtime_frame::Layout;
use markdown_runtime_wire::{
    binary::{ElementBudget, PayloadCodec, Reader, Writer},
    document::{self, Encoding, Payload},
};
use schemars::{JsonSchema, generate::Contract};
use serde::{
    Deserialize, Deserializer, Serialize,
    de::{DeserializeOwned, Error},
};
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
    #[serde(default = "samples")]
    samples: Samples,
}

fn enabled() -> bool {
    true
}

fn label() -> Option<String> {
    Some("auto".into())
}

#[derive(Clone, Debug, PartialEq, Deserialize, Serialize, JsonSchema)]
struct Samples(
    #[serde(deserialize_with = "read_samples")]
    #[schemars(with = "Vec<u8>", length(max = MAX_SAMPLES), inner(range(max = MAX_SAMPLE)))]
    Vec<u8>,
);

fn samples() -> Samples {
    Samples(vec![7])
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
    tfmb: Option<Vec<u8>>,
}

fn cases() -> serde_json::Result<Vec<Case>> {
    serde_json::from_str(include_str!(
        "../../../../tests/fixtures/contract-bindings.json"
    ))
}

#[test]
fn serde_matches_shared_cases() -> Result<()> {
    for case in cases()? {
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

fn settings_nodes() -> Result<ResolvedNodes> {
    let mut exporter = NodeExporter::default();
    exporter.register::<Settings>("example", "example.settings")?;
    exporter.finish()?.resolve()
}

fn read_payload<T: DeserializeOwned>(
    layout: &Layout,
    data: &[u8],
) -> std::result::Result<T, markdown_runtime_wire::Error> {
    let mut reader = Reader::new(data);
    let value = layout.read(&mut reader, &mut ElementBudget::new(128))?;
    reader.finish()?;
    Ok(value)
}

#[test]
fn tfmb_matches_shared_cases() -> Result<()> {
    let nodes = settings_nodes()?;
    let layout = &nodes.payload_layout()[0].1;

    for case in cases()? {
        let Some(bytes) = case.tfmb else {
            assert!(case.expected.is_none(), "{}: missing frame", case.name);
            continue;
        };

        let expected = case.expected.as_ref().unwrap_or(&case.input);
        let decoded = document::decode(&bytes, 4096, |kind, data| {
            assert_eq!(kind, 0);
            let Payload::Inline(data) = data else {
                panic!("expected inline settings")
            };

            // Check that a rejected frame carries the intended value before applying serde constraints.
            let payload = read_payload::<Value>(layout, data).unwrap();
            assert_eq!(&payload, expected, "{}", case.name);

            let settings = read_payload::<Settings>(layout, data);
            assert_eq!(settings.is_ok(), case.expected.is_some(), "{}", case.name);
            Ok(settings?.into())
        });

        if case.expected.is_none() {
            assert!(decoded.is_err(), "{}", case.name);
            continue;
        }

        let document = decoded.unwrap_or_else(|err| panic!("{}: {err}", case.name));
        let mut writer = Writer::new(4096);

        document::write(&mut writer, &document, true, |writer, data, _| {
            let settings = data.downcast_ref::<Settings>().unwrap();
            assert_eq!(
                &serde_json::to_value(settings).unwrap(),
                expected,
                "{}",
                case.name
            );
            layout.write(writer, settings)?;

            Ok(Encoding::Inline(0))
        })?;

        assert_eq!(writer.into_bytes(), bytes, "{}", case.name);
    }

    Ok(())
}

#[test]
fn exported_contract_matches_host_fixture() -> Result<()> {
    let request = ContractSchema::of::<Settings>(Contract::Deserialize, "$.request", None)?;
    let contract = json!({
        "request": request,
        "document": settings_nodes()?,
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
