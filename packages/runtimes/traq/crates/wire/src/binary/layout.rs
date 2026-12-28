use super::{Layout, Reader, Result, Writer, invalid};
use serde_json::Value;
use std::sync::LazyLock;

pub static KINDS: LazyLock<Vec<(String, Layout)>> = LazyLock::new(|| {
    serde_json::from_str(include_str!(concat!(
        env!("OUT_DIR"),
        "/payload-layout.json"
    )))
    .expect("validated AST layout")
});

// Empty records and literal fields can consume zero encoded bytes.
pub(super) struct ElementBudget {
    limit: usize,
    used: usize,
}

impl ElementBudget {
    pub(super) fn new(limit: usize) -> Self {
        Self { limit, used: 0 }
    }

    fn charge(&mut self, count: usize) -> Result<()> {
        let actual = self.used.checked_add(count);
        self.used = actual.filter(|&n| n <= self.limit).ok_or_else(|| {
            markdown_runtime_wire::Error::limit("payload_bytes", self.limit, actual)
        })?;
        Ok(())
    }
}

pub(super) trait PayloadCodec {
    fn write(&self, w: &mut Writer, value: &Value) -> Result<()>;
    fn read(&self, r: &mut Reader<'_>, elements: &mut ElementBudget) -> Result<Value>;
    fn minimum_bytes(&self) -> usize;
}

impl PayloadCodec for Layout {
    fn write(&self, w: &mut Writer, v: &Value) -> Result<()> {
        match self {
            Self::String => w.string(v.as_str().ok_or_else(invalid)?)?,
            Self::Boolean => w.byte(u8::from(v.as_bool().ok_or_else(invalid)?))?,
            Self::Uint => w.var(
                v.as_u64()
                    .and_then(|n| u32::try_from(n).ok())
                    .ok_or_else(invalid)?,
            )?,
            Self::Float => w.bytes(&v.as_f64().ok_or_else(invalid)?.to_le_bytes())?,
            Self::Literal(text) if v.as_str() == Some(text) => (),
            Self::Literal(_) => return Err(invalid()),
            Self::Variants(items) => w.count(
                items
                    .iter()
                    .position(|item| v.as_str() == Some(item))
                    .ok_or_else(invalid)?,
            )?,
            Self::Nullable(inner) => {
                w.byte(u8::from(!v.is_null()))?;

                if !v.is_null() {
                    inner.write(w, v)?;
                }
            }
            Self::Array(item) => {
                let values = v.as_array().ok_or_else(invalid)?;
                w.count(values.len())?;

                for value in values {
                    item.write(w, value)?;
                }
            }
            Self::Object(fields) => {
                let data = v.as_object().ok_or_else(invalid)?;

                if data.len() != fields.len() {
                    return Err(invalid());
                }

                for (name, field) in fields {
                    field.write(w, data.get(name).ok_or_else(invalid)?)?;
                }
            }
            Self::Choice(items) => {
                let index = items
                    .iter()
                    .position(|item| {
                        item.choice_tag().is_some_and(|(name, tag)| {
                            v.get(name).and_then(Value::as_str) == Some(tag)
                        })
                    })
                    .ok_or_else(invalid)?;

                w.count(index)?;
                items[index].write(w, v)?;
            }
        }

        Ok(())
    }

    fn minimum_bytes(&self) -> usize {
        match self {
            Self::Literal(_) => 0,
            Self::Float => 8,
            Self::Object(fields) => fields.iter().map(|(_, field)| field.minimum_bytes()).sum(),
            Self::Choice(options) => 1 + options.iter().map(Self::minimum_bytes).min().unwrap_or(0),
            Self::Boolean
            | Self::Uint
            | Self::String
            | Self::Variants(_)
            | Self::Nullable(_)
            | Self::Array(_) => 1,
        }
    }

    fn read(&self, r: &mut Reader<'_>, elements: &mut ElementBudget) -> Result<Value> {
        Ok(match self {
            Self::String => Value::String(r.string()?.to_owned()),
            Self::Boolean => Value::Bool(r.boolean()?),
            Self::Uint => r.var()?.into(),
            Self::Float => {
                let value = f64::from_le_bytes(r.take(8)?.try_into().unwrap());

                serde_json::Number::from_f64(value)
                    .ok_or_else(invalid)?
                    .into()
            }
            Self::Literal(text) => Value::String(text.clone()),
            Self::Variants(items) => {
                Value::String(items.get(r.var()? as usize).ok_or_else(invalid)?.clone())
            }
            Self::Nullable(inner) => {
                if r.boolean()? {
                    inner.read(r, elements)?
                } else {
                    Value::Null
                }
            }
            Self::Array(item) => {
                let length = r.var()? as usize;

                elements.charge(length)?;

                if length.saturating_mul(item.minimum_bytes()) > r.0.len() {
                    return Err(invalid());
                }

                let mut values = Vec::new();

                for _ in 0..length {
                    values.push(item.read(r, elements)?);
                }

                Value::Array(values)
            }
            Self::Object(fields) => {
                let mut data = serde_json::Map::new();

                for (name, field) in fields {
                    data.insert(name.clone(), field.read(r, elements)?);
                }

                Value::Object(data)
            }
            Self::Choice(items) => items
                .get(r.var()? as usize)
                .ok_or_else(invalid)?
                .read(r, elements)?,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn choices_use_the_shared_literal_and_preserve_branch_indices() {
        for name in ["type", "kind"] {
            let shape = json!({"choice": [
                {"object": [[name, {"literal": "plain"}]]},
                {"object": [["flag", "boolean"], [name, {"literal": "active"}]]}
            ]});
            let layout: Layout = serde_json::from_value(shape.clone()).unwrap();
            assert_eq!(serde_json::to_value(&layout).unwrap(), shape);

            let value = json!({(name): "active", "flag": true});
            let mut writer = Writer::new(1024);
            layout.write(&mut writer, &value).unwrap();
            assert_eq!(writer.as_slice(), [1, 1]);
            assert_eq!(
                layout
                    .read(&mut Reader(writer.as_slice()), &mut ElementBudget::new(0))
                    .unwrap(),
                value
            );
            assert!(
                layout
                    .write(&mut Writer::new(1024), &json!({(name): "other"}))
                    .is_err()
            );
            assert!(
                layout
                    .read(&mut Reader(&[2]), &mut ElementBudget::new(0))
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
        let flags = Layout::Array(Box::new(Layout::Object(vec![])));
        let mut remaining = ElementBudget::new(2);

        for (encoded, expected) in [(0, json!([])), (2, json!([{}, {}]))] {
            let mut writer = Writer::new(1024);
            flags.write(&mut writer, &expected).unwrap();
            assert_eq!(writer.as_slice(), [encoded]);
            assert_eq!(
                flags
                    .read(&mut Reader(writer.as_slice()), &mut remaining)
                    .unwrap(),
                expected
            );
        }

        let error = flags.read(&mut Reader(&[1]), &mut remaining).unwrap_err();
        assert_eq!(error.limit, Some(2));
        assert_eq!(error.actual, Some(3));
        assert!(
            flags
                .read(
                    &mut Reader(&[255, 255, 255, 255, 15]),
                    &mut ElementBudget::new(2)
                )
                .is_err()
        );
    }

    #[test]
    fn array_length_requires_the_minimum_encoded_space_for_each_record() {
        let pair = Layout::Array(Box::new(Layout::Object(vec![
            ("key".into(), Layout::Literal("fixed".into())),
            ("value".into(), Layout::Float),
        ])));

        let mut input = Reader(&[2, 0, 0]);
        assert!(pair.read(&mut input, &mut ElementBudget::new(2)).is_err());
        assert_eq!(input.0, [0, 0]);
    }
}
