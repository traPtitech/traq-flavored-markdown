use crate::{
    ContractSchema, ContractShape as Shape, NodeContract, Result, validation::validate_nodes,
};
use markdown_runtime_frame::{Layout, compare_utf16};
use std::collections::BTreeMap;

pub(crate) fn payload_layout(
    nodes: &BTreeMap<String, NodeContract>,
) -> Result<Vec<(String, Layout)>> {
    validate_kind_count(nodes.len())?;

    if nodes.contains_key("") {
        return Err("$.nodes: empty binary kind name".into());
    }

    validate_nodes(nodes)?;
    let mut result = Vec::with_capacity(nodes.len());

    for (kind, node) in nodes {
        let path = format!("$.nodes.{kind}.schema");
        result.push((
            kind.clone(),
            node.schema.layout(&node.schema.root().shape, &path)?,
        ));
    }

    result.sort_unstable_by(|(a, _), (b, _)| compare_utf16(a, b));
    Ok(result)
}

fn validate_kind_count(count: usize) -> Result<()> {
    let capacity = usize::from(u16::MAX) + 1;
    if count > capacity {
        return Err(format!("$.nodes: {count} kinds exceed the {capacity} binary kind IDs").into());
    }

    Ok(())
}

impl ContractSchema {
    fn layout(&self, shape: &Shape, path: &str) -> Result<Layout> {
        Ok(match shape {
            Shape::Reference { name } => {
                let definition = self
                    .definitions()
                    .iter()
                    .find(|item| item.name == *name)
                    .expect("resolved local definition");
                self.layout(&definition.shape, &format!("{path} -> {name}"))?
            }
            Shape::Boolean => Layout::Boolean,
            Shape::String { .. } => Layout::String,
            Shape::Integer { .. } => Layout::Uint,
            Shape::Number { .. } => Layout::Float,
            Shape::Literal { value } => Layout::Literal(value.clone()),
            Shape::Enum { values } => {
                let mut variants = values.clone();
                variants.sort_unstable_by(|a, b| compare_utf16(a, b));
                Layout::Variants(variants)
            }
            Shape::Array { items, .. } => {
                Layout::Array(Box::new(self.layout(items, &format!("{path}.items"))?))
            }
            Shape::Nullable { inner } => Layout::Nullable(Box::new(self.layout(inner, path)?)),
            Shape::Object { fields } => {
                let mut members = Vec::with_capacity(fields.len());

                for field in fields {
                    let path = format!("{path}.{}", field.name);
                    if !field.required {
                        return Err(format!("{path}: optional binary field").into());
                    }

                    members.push((field.name.clone(), self.layout(&field.shape, &path)?));
                }

                members.sort_unstable_by(|(a, _), (b, _)| compare_utf16(a, b));
                Layout::Object(members)
            }
            Shape::Union { variants, .. } => {
                let mut choices = variants
                    .iter()
                    .enumerate()
                    .map(|(index, item)| self.layout(item, &format!("{path}.variants[{index}]")))
                    .collect::<Result<Vec<_>>>()?;

                Layout::choice_discriminator(&choices)
                    .map_err(|cause| format!("{path}: {cause}"))?;

                fn tag(item: &Layout) -> &str {
                    item.choice_tag().expect("validated choice").1
                }

                choices.sort_unstable_by(|a, b| compare_utf16(tag(a), tag(b)));
                Layout::Choice(choices)
            }
        })
    }
}

#[cfg(test)]
mod tests {
    use super::validate_kind_count;

    #[test]
    fn binary_kind_ids_cover_the_full_zero_based_u16_range() {
        assert!(validate_kind_count(65_536).is_ok());
        assert!(validate_kind_count(65_537).is_err());
    }
}
