use crate::{
    ContractSchema, ContractShape as Shape, NodeContract, Result, validation::validate_nodes,
};
use markdown_runtime_frame::{Layout, MAX_LAYOUT_DEPTH, MAX_LAYOUT_KINDS, compare_utf16};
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
            node.schema.layout(&node.schema.root().shape, &path, 1)?,
        ));
    }

    result.sort_unstable_by(|(a, _), (b, _)| compare_utf16(a, b));
    Ok(result)
}

fn validate_kind_count(count: usize) -> Result<()> {
    if count > MAX_LAYOUT_KINDS {
        return Err(format!(
            "$.nodes: {count} kinds exceed the {MAX_LAYOUT_KINDS} binary kind IDs"
        )
        .into());
    }

    Ok(())
}

impl ContractSchema {
    fn layout(&self, shape: &Shape, path: &str, depth: usize) -> Result<Layout> {
        if depth > MAX_LAYOUT_DEPTH {
            return Err(format!("{path}: binary layout depth exceeds {MAX_LAYOUT_DEPTH}").into());
        }

        Ok(match shape {
            Shape::Reference { name } => {
                let definition = self
                    .definitions()
                    .iter()
                    .find(|item| item.name == *name)
                    .expect("resolved local definition");
                self.layout(&definition.shape, &format!("{path} -> {name}"), depth)?
            }
            Shape::Boolean => Layout::Boolean,
            Shape::String { .. } => Layout::String,
            Shape::Integer { .. } => Layout::Uint,
            Shape::Number { .. } => Layout::Float,
            Shape::Literal { value } => Layout::Literal(value.clone()),
            Shape::Enum { values } => {
                let mut variants = values.clone();
                variants.sort_unstable_by(|a, b| compare_utf16(a, b));
                Layout::Variants(
                    variants
                        .try_into()
                        .map_err(|cause| format!("{path}: {cause}"))?,
                )
            }
            Shape::Array { items, .. } => Layout::Array(Box::new(self.layout(
                items,
                &format!("{path}.items"),
                depth + 1,
            )?)),
            Shape::Nullable { inner } => {
                Layout::Nullable(Box::new(self.layout(inner, path, depth + 1)?))
            }
            Shape::Object { fields } => {
                let mut members = Vec::with_capacity(fields.len());

                for field in fields {
                    let path = format!("{path}.{}", field.name);
                    if !field.required {
                        return Err(format!("{path}: optional binary field").into());
                    }

                    members.push((
                        field.name.clone(),
                        self.layout(&field.shape, &path, depth + 1)?,
                    ));
                }

                members.sort_unstable_by(|(a, _), (b, _)| compare_utf16(a, b));
                Layout::Object(
                    members
                        .try_into()
                        .map_err(|cause| format!("{path}: {cause}"))?,
                )
            }
            Shape::Union { variants, .. } => {
                let mut choices = variants
                    .iter()
                    .enumerate()
                    .map(|(index, item)| {
                        self.layout(item, &format!("{path}.variants[{index}]"), depth + 1)
                    })
                    .collect::<Result<Vec<_>>>()?;

                fn tag(item: &Layout) -> &str {
                    item.choice_tag().map_or("", |(_, tag)| tag)
                }

                choices.sort_unstable_by(|a, b| compare_utf16(tag(a), tag(b)));
                Layout::Choice(
                    choices
                        .try_into()
                        .map_err(|cause| format!("{path}: {cause}"))?,
                )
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
