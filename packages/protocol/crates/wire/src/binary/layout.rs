use super::{Error, Reader, Result, Writer, invalid};
use markdown_runtime_frame::Layout;
use serde::{Serialize, de::DeserializeOwned};

mod decode;
mod encode;

// Empty records and literal fields can consume zero encoded bytes.
pub struct ElementBudget {
    limit: usize,
    used: usize,
}

impl ElementBudget {
    pub fn new(limit: usize) -> Self {
        Self { limit, used: 0 }
    }

    fn charge(&mut self, count: usize) -> Result<()> {
        let actual = self.used.checked_add(count);
        self.used = actual
            .filter(|&n| n <= self.limit)
            .ok_or_else(|| crate::Error::limit("payload_bytes", self.limit, actual))?;
        Ok(())
    }
}

/// Serde structs follow the generated field layout. Internally tagged enums
/// select a choice with their first field.
pub trait PayloadCodec {
    fn write<T: Serialize + ?Sized>(&self, writer: &mut Writer, value: &T) -> Result<()>;
    fn read<T: DeserializeOwned>(
        &self,
        reader: &mut Reader<'_>,
        elements: &mut ElementBudget,
    ) -> Result<T>;
    fn minimum_bytes(&self) -> usize;
}

impl PayloadCodec for Layout {
    fn write<T: Serialize + ?Sized>(&self, writer: &mut Writer, value: &T) -> Result<()> {
        let tag = value.serialize(encode::Encoder {
            layout: self,
            writer,
        })?;

        if tag.is_some() {
            return Err(invalid());
        }

        Ok(())
    }

    fn read<T: DeserializeOwned>(
        &self,
        reader: &mut Reader<'_>,
        elements: &mut ElementBudget,
    ) -> Result<T> {
        T::deserialize(decode::Decoder {
            layout: self,
            reader,
            elements,
        })
    }

    fn minimum_bytes(&self) -> usize {
        match self {
            Self::Literal(_) => 0,
            Self::Float => 8,
            Self::Object(fields) => fields
                .as_slice()
                .iter()
                .map(|(_, field)| field.minimum_bytes())
                .sum(),
            Self::Choice(options) => {
                1 + options
                    .as_slice()
                    .iter()
                    .map(Self::minimum_bytes)
                    .min()
                    .unwrap_or(0)
            }
            Self::Boolean
            | Self::Uint
            | Self::String
            | Self::Variants(_)
            | Self::Nullable(_)
            | Self::Array(_) => 1,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn native_fields_follow_contract_order_across_nested_values() {
        #[derive(Debug, PartialEq, Serialize, serde::Deserialize)]
        struct Record {
            title: Option<String>,
            size: u8,
            items: Vec<Option<String>>,
            enabled: bool,
            code: u32,
        }

        let layout: Layout = serde_json::from_value(json!({"object": [
            ["code", "uint"], ["enabled", "boolean"], ["items", {"array":{"nullable":"string"}}],
            ["size", "uint"], ["title", {"nullable":"string"}]
        ]}))
        .unwrap();
        let record = Record {
            title: Some("title".into()),
            size: 5,
            items: vec![None, Some("item".into())],
            enabled: true,
            code: 255,
        };

        let mut writer = Writer::new(64);
        writer.byte(42).unwrap();
        layout.write(&mut writer, &record).unwrap();

        assert_eq!(
            writer.as_slice(),
            b"\x2a\xff\x01\x01\x02\x00\x01\x04item\x05\x01\x05title"
        );
        let mut reader = Reader::new(&writer.as_slice()[1..]);
        let decoded: Record = layout
            .read(&mut reader, &mut ElementBudget::new(2))
            .unwrap();

        reader.finish().unwrap();
        assert_eq!(decoded, record);

        let err = layout.write(&mut Writer::new(5), &record).unwrap_err();
        assert_eq!(err.resource.as_deref(), Some("output_bytes"));
    }

    #[test]
    fn native_scalars_reject_out_of_range_or_malformed_input() {
        let mut writer = Writer::new(64);
        assert!(Layout::Uint.write(&mut writer, &-1).is_err());
        assert!(Layout::Uint.write(&mut writer, &u64::MAX).is_err());
        assert!(Layout::Float.write(&mut writer, &f64::NAN).is_err());
        assert!(Layout::Boolean.write(&mut writer, &"true").is_err());

        let mut budget = ElementBudget::new(0);

        assert!(
            Layout::Uint
                .read::<u8>(&mut Reader::new(&[128, 2]), &mut budget)
                .is_err()
        );
        assert!(
            Layout::Float
                .read::<f64>(&mut Reader::new(&f64::INFINITY.to_le_bytes()), &mut budget)
                .is_err()
        );
        assert!(
            Layout::Boolean
                .read::<bool>(&mut Reader::new(&[2]), &mut budget)
                .is_err()
        );
        assert!(
            Layout::String
                .read::<String>(&mut Reader::new(&[1, 0xff]), &mut budget)
                .is_err()
        );
    }

    #[test]
    fn layout_rejects_ambiguous_fields_and_variants() {
        for shape in [
            json!({"variants": []}),
            json!({"variants": ["red", "red"]}),
            json!({"object": [["", "uint"]]}),
            json!({"object": [["id", "uint"], ["id", "string"]]}),
        ] {
            assert!(
                serde_json::from_value::<Layout>(shape.clone()).is_err(),
                "{shape}"
            );
        }
    }

    #[test]
    fn variants_keep_wire_order_in_both_directions() {
        let shape = json!({"variants": ["red", "blue", "green"]});
        let layout: Layout = serde_json::from_value(shape.clone()).unwrap();
        assert_eq!(serde_json::to_value(&layout).unwrap(), shape);

        let mut writer = Writer::new(4);
        layout.write(&mut writer, "green").unwrap();
        assert_eq!(writer.as_slice(), [2]);
        assert!(layout.write(&mut writer, "unknown").is_err());

        let red: String = layout
            .read(&mut Reader::new(&[0]), &mut ElementBudget::new(0))
            .unwrap();
        assert_eq!(red, "red");
    }

    #[test]
    fn choices_use_the_shared_literal_and_preserve_branch_indices() {
        for name in ["type", "kind"] {
            let shape = json!({"choice": [
                {"object": [[name, {"literal": "plain"}]]},
                {"object": [["flag", "boolean"], [name, {"literal": "active"}]]}
            ]});
            let layout: Layout = serde_json::from_value(shape.clone()).unwrap();
            assert_eq!(serde_json::to_value(&layout).unwrap(), shape);

            #[derive(Serialize)]
            #[serde(tag = "type", rename_all = "lowercase")]
            enum Action {
                Active { flag: bool },
                Other,
            }

            #[derive(Serialize)]
            #[serde(tag = "kind", rename_all = "lowercase")]
            enum Event {
                Active { flag: bool },
            }

            let value = json!({(name): "active", "flag": true});
            let mut writer = Writer::new(1024);
            if name == "type" {
                layout
                    .write(&mut writer, &Action::Active { flag: true })
                    .unwrap();
            } else {
                layout
                    .write(&mut writer, &Event::Active { flag: true })
                    .unwrap();
            }
            assert_eq!(writer.as_slice(), [1, 1]);
            assert_eq!(
                layout
                    .read::<serde_json::Value>(
                        &mut Reader::new(writer.as_slice()),
                        &mut ElementBudget::new(0)
                    )
                    .unwrap(),
                value
            );
            assert!(
                layout
                    .write(&mut Writer::new(1024), &Action::Other)
                    .is_err()
            );
            assert!(
                layout
                    .read::<serde_json::Value>(&mut Reader::new(&[2]), &mut ElementBudget::new(0))
                    .is_err()
            );
        }
    }

    #[test]
    fn choices_require_one_consistent_and_unique_literal_per_object() {
        let plain = json!({"object": [["kind", {"literal": "plain"}]]});

        for choice in [
            json!([]),
            json!([{"literal": "plain"}]),
            json!([{"object": [["kind", "string"]]}]),
            json!([{"object": [["kind", {"literal": ""}]]}]),
            json!([{"object": [["kind", {"literal": "a"}], ["kind", "string"]]}]),
            json!([{"object": [["kind", {"literal": "a"}], ["type", {"literal": "b"}]]}]),
            json!([plain, {"object": [["type", {"literal": "active"}]]}]),
            json!([plain, plain]),
            json!([{"object": [["nested", plain]]}]),
        ] {
            assert!(
                serde_json::from_value::<Layout>(json!({"choice": choice})).is_err(),
                "{choice}"
            );
        }
    }

    #[test]
    fn zero_width_arrays_share_an_element_budget() {
        let flags = Layout::Array(Box::new(Layout::Object(Vec::new().try_into().unwrap())));
        let mut remaining = ElementBudget::new(2);

        for (encoded, expected) in [(0, json!([])), (2, json!([{}, {}]))] {
            let mut writer = Writer::new(1024);
            #[derive(Serialize)]
            struct Empty {}

            let items: Vec<_> = (0..encoded).map(|_| Empty {}).collect();
            flags.write(&mut writer, &items).unwrap();
            assert_eq!(writer.as_slice(), [encoded]);
            assert_eq!(
                flags
                    .read::<serde_json::Value>(&mut Reader::new(writer.as_slice()), &mut remaining)
                    .unwrap(),
                expected
            );
        }

        let error = flags
            .read::<serde_json::Value>(&mut Reader::new(&[1]), &mut remaining)
            .unwrap_err();
        assert_eq!(error.limit, Some(2));
        assert_eq!(error.actual, Some(3));
        assert!(
            flags
                .read::<serde_json::Value>(
                    &mut Reader::new(&[255, 255, 255, 255, 15]),
                    &mut ElementBudget::new(2)
                )
                .is_err()
        );
    }

    #[test]
    fn array_length_requires_the_minimum_encoded_space_for_each_record() {
        let pair = Layout::Array(Box::new(Layout::Object(
            vec![
                ("key".into(), Layout::Literal("fixed".into())),
                ("value".into(), Layout::Float),
            ]
            .try_into()
            .unwrap(),
        )));

        let mut input = Reader::new(&[2, 0, 0]);
        assert!(
            pair.read::<serde_json::Value>(&mut input, &mut ElementBudget::new(2))
                .is_err()
        );
        assert_eq!(input.remaining(), [0, 0]);
    }
}
