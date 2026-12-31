//! Resolve the supported Schemars subset once for all contract consumers.
use crate::{
    ContractField, ContractShape as Shape, IntegerFormat, Result,
    resolution::{Resolver, description},
};
use serde_json::Value;
use std::collections::BTreeSet;

impl<'a> Resolver<'a> {
    pub(crate) fn shape(&mut self, schema: &'a Value, path: &str) -> Result<Shape> {
        if let Some(reference) = schema.get("$ref") {
            keys(schema, path, &["$ref"])?;
            return self.reference(reference, path);
        }

        if let Some(variants) = schema.get("oneOf") {
            keys(schema, path, &["oneOf"])?;
            return self.union(variants, &format!("{path}.oneOf"));
        }

        if let Some(variants) = schema.get("anyOf") {
            keys(schema, path, &["anyOf"])?;
            let (inner, null) = nullable_pair(variants, path, |v| v["type"] == "null")?;
            keys(null, path, &["type"])?;

            return Ok(Shape::Nullable {
                inner: Box::new(self.shape(inner, path)?),
            });
        }

        let kind = schema.get("type");

        // Literal constraints apply to the entire value, including a possible null.
        if let Some(value) = schema.get("const") {
            keys(schema, path, &["type", "const"])?;

            if let Some(text) = value.as_str()
                && kind.is_none_or(|kind| kind == "string")
            {
                return Ok(Shape::Literal {
                    value: text.to_owned(),
                });
            }

            return Err(format!("{path}.const: expected a string literal").into());
        }

        if let Some(values) = schema.get("enum") {
            keys(schema, path, &["type", "enum"])?;
            let values = unique_strings(values, &format!("{path}.enum"))?;

            if kind.and_then(Value::as_str) != Some("string") || values.is_empty() {
                return Err(format!("{path}.enum: expected a nonempty string enum").into());
            }

            return Ok(Shape::Enum {
                values: values.into_iter().map(str::to_owned).collect(),
            });
        }

        match kind {
            Some(types @ Value::Array(_)) => {
                let (inner, _) = nullable_pair(types, path, |v| v == "null")?;

                Ok(Shape::Nullable {
                    inner: Box::new(self.typed(schema, Some(inner), path)?),
                })
            }
            kind => self.typed(schema, kind, path),
        }
    }

    fn typed(&mut self, schema: &'a Value, kind: Option<&Value>, path: &str) -> Result<Shape> {
        match kind.and_then(Value::as_str) {
            Some("boolean") => {
                keys(schema, path, &["type"])?;
                Ok(Shape::Boolean)
            }
            Some("string") => {
                keys(schema, path, &["type", "minLength", "maxLength"])?;
                let (min_length, max_length) = lengths(schema, path, "minLength", "maxLength")?;

                Ok(Shape::String {
                    min_length,
                    max_length,
                })
            }
            Some("integer") => integer(schema, path),
            Some("number") => number(schema, path),
            Some("array") => {
                keys(schema, path, &["type", "items", "minItems", "maxItems"])?;
                let (min_items, max_items) = lengths(schema, path, "minItems", "maxItems")?;
                let items = self.shape(&schema["items"], &format!("{path}.items"))?;

                Ok(Shape::Array {
                    items: Box::new(items),
                    min_items,
                    max_items,
                })
            }
            Some("object") => self.object(schema, path),
            _ => Err(format!("{path}: unsupported schema type").into()),
        }
    }

    fn object(&mut self, schema: &'a Value, path: &str) -> Result<Shape> {
        keys(
            schema,
            path,
            &["type", "properties", "required", "additionalProperties"],
        )?;

        if schema["additionalProperties"] != false {
            return Err(format!("{path}: objects must reject unknown properties").into());
        }

        let properties = match schema.get("properties") {
            None => None,
            Some(Value::Object(properties)) => Some(properties),
            _ => return Err(format!("{path}.properties: expected an object").into()),
        };

        let required = match schema.get("required") {
            None => Vec::new(),
            Some(names) => unique_strings(names, &format!("{path}.required"))?,
        };

        for &name in &required {
            if !properties.is_some_and(|fields| fields.contains_key(name)) {
                return Err(format!("{path}.required: missing property {name}").into());
            }
        }

        let mut fields = Vec::new();

        for (name, field) in properties.into_iter().flatten() {
            if name.is_empty() {
                return Err(format!("{path}.properties: empty field name").into());
            }

            let path = format!("{path}.properties.{name}");

            fields.push(ContractField {
                name: name.clone(),
                required: required.contains(&name.as_str()),
                shape: self.shape(field, &path)?,
                description: description(field, &path)?,
                default: field.get("default").cloned(),
            });
        }

        Ok(Shape::Object { fields })
    }

    fn union(&mut self, schemas: &'a Value, path: &str) -> Result<Shape> {
        let schemas = schemas
            .as_array()
            .filter(|items| items.len() >= 2)
            .ok_or_else(|| format!("{path}: expected two or more choices"))?;

        let variants = schemas
            .iter()
            .enumerate()
            .map(|(index, item)| self.shape(item, &format!("{path}[{index}]")))
            .collect::<Result<Vec<_>>>()?;

        let mut discriminator = None;
        let mut tags = BTreeSet::new();

        for (index, variant) in variants.iter().enumerate() {
            let (name, value) = self.tag(variant).ok_or_else(|| {
                format!("{path}[{index}]: expected one required literal discriminator")
            })?;

            if *discriminator.get_or_insert(name) != name || !tags.insert(value) {
                return Err(
                    format!("{path}[{index}]: inconsistent or duplicate discriminator").into(),
                );
            }
        }

        let discriminator = discriminator.expect("at least two variants").to_owned();

        Ok(Shape::Union {
            variants,
            discriminator,
        })
    }

    fn tag<'b>(&'b self, variant: &'b Shape) -> Option<(&'b str, &'b str)> {
        let Shape::Object { fields } = self.target(variant) else {
            return None;
        };

        let mut literals = fields
            .iter()
            .filter_map(|field| match self.target(&field.shape) {
                Shape::Literal { value } => Some((field, value)),
                _ => None,
            });
        let (field, value) = literals.next()?;

        if literals.next().is_some()
            || !field.required
            || value.is_empty()
            || !field.name.starts_with(|c: char| c.is_ascii_lowercase())
            || !field
                .name
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '_')
        {
            return None;
        }

        Some((&field.name, value))
    }
}

fn keys(schema: &Value, path: &str, allowed: &[&str]) -> Result<()> {
    let object = schema
        .as_object()
        .ok_or_else(|| format!("{path}: expected a schema object"))?;

    for name in object.keys() {
        if !matches!(
            name.as_str(),
            "$schema" | "$defs" | "title" | "description" | "default"
        ) && !allowed.contains(&name.as_str())
        {
            return Err(format!("{path}.{name}: unsupported schema keyword").into());
        }
    }

    Ok(())
}

fn unique_strings<'a>(value: &'a Value, path: &str) -> Result<Vec<&'a str>> {
    let items = value
        .as_array()
        .ok_or_else(|| format!("{path}: expected an array of strings"))?;
    let mut seen = BTreeSet::new();
    let mut strings = Vec::with_capacity(items.len());

    for (index, item) in items.iter().enumerate() {
        let text = item
            .as_str()
            .ok_or_else(|| format!("{path}[{index}]: expected a string"))?;
        if !seen.insert(text) {
            return Err(format!("{path}[{index}]: duplicate value {text:?}").into());
        }

        strings.push(text);
    }

    Ok(strings)
}

fn nullable_pair<'a>(
    variants: &'a Value,
    path: &str,
    is_null: impl Fn(&Value) -> bool,
) -> Result<(&'a Value, &'a Value)> {
    if let Some([a, b]) = variants.as_array().map(Vec::as_slice)
        && is_null(a) != is_null(b)
    {
        return Ok(if is_null(a) { (b, a) } else { (a, b) });
    }

    Err(format!("{path}: expected a nullable pair").into())
}

fn numeric_bounds(
    schema: &Value,
    path: &str,
    min: &str,
    max: &str,
) -> Result<(Option<f64>, Option<f64>)> {
    let bound = |name: &str| -> Result<Option<f64>> {
        schema
            .get(name)
            .map(|value| {
                value
                    .as_f64()
                    .filter(|n| n.is_finite())
                    .ok_or_else(|| format!("{path}.{name}: expected a finite number").into())
            })
            .transpose()
    };

    let bounds = (bound(min)?, bound(max)?);

    if let (Some(lower), Some(upper)) = bounds
        && lower > upper
    {
        return Err(format!("{path}: {min} exceeds {max}").into());
    }

    Ok(bounds)
}

fn lengths(schema: &Value, path: &str, min: &str, max: &str) -> Result<(Option<u64>, Option<u64>)> {
    const MAX_SAFE_INTEGER: f64 = ((1u64 << 53) - 1) as f64;
    let (lower, upper) = numeric_bounds(schema, path, min, max)?;

    let check = |value: f64, key: &str| -> Result<u64> {
        if value.fract() != 0.0 || !(0.0..=MAX_SAFE_INTEGER).contains(&value) {
            return Err(format!("{path}.{key}: invalid length bound").into());
        }

        Ok(value as u64)
    };

    Ok((
        lower.map(|n| check(n, min)).transpose()?,
        upper.map(|n| check(n, max)).transpose()?,
    ))
}

fn integer(schema: &Value, path: &str) -> Result<Shape> {
    keys(schema, path, &["type", "format", "minimum", "maximum"])?;

    let format = match schema["format"].as_str() {
        Some("uint8") => IntegerFormat::Uint8,
        Some("uint16") => IntegerFormat::Uint16,
        Some("uint32") => IntegerFormat::Uint32,
        _ => return Err(format!("{path}.format: unsupported integer").into()),
    };

    let (min, max) = numeric_bounds(schema, path, "minimum", "maximum")?;

    let check = |value: f64, key: &str| -> Result<u32> {
        if value.fract() != 0.0 || !(0.0..=f64::from(format.maximum())).contains(&value) {
            return Err(format!("{path}.{key}: invalid unsigned integer bound").into());
        }

        Ok(value as u32)
    };

    Ok(Shape::Integer {
        format,
        min: check(min.unwrap_or(0.0), "minimum")?,
        max: check(max.unwrap_or_else(|| format.maximum().into()), "maximum")?,
    })
}

fn number(schema: &Value, path: &str) -> Result<Shape> {
    keys(schema, path, &["type", "format", "minimum", "maximum"])?;

    if let Some(format) = schema.get("format")
        && !matches!(format.as_str(), Some("double" | "float"))
    {
        return Err(format!("{path}.format: unsupported number").into());
    }

    let (min, max) = numeric_bounds(schema, path, "minimum", "maximum")?;

    Ok(Shape::Number {
        min: min.unwrap_or(f64::MIN),
        max: max.unwrap_or(f64::MAX),
    })
}
