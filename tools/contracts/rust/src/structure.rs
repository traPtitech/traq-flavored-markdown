use crate::{ContractSchema, ContractShape};
use markdown_ast::{ChildStructure, NodeRole, NodeStructure};
use serde::Serialize;
use std::{any::TypeId, collections::HashMap};

#[derive(Debug, Serialize)]
pub struct StructureContract {
    role: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    parents: Option<Vec<String>>,
    children: ChildContract,
}

#[derive(Debug, Serialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum ChildContract {
    Any,
    Leaf,
    Roles {
        roles: Vec<&'static str>,
        nonempty: bool,
    },
    Types {
        types: Vec<String>,
        nonempty: bool,
    },
    Sequence {
        prefix: Vec<String>,
        rest: String,
        #[serde(rename = "arityField", skip_serializing_if = "Option::is_none")]
        arity_field: Option<&'static str>,
    },
}

impl StructureContract {
    pub(crate) fn validate(&self, schema: &ContractSchema, kind: &str) -> crate::Result<()> {
        let path = format!("$.nodes.{kind}.structure.children");

        match &self.children {
            ChildContract::Roles {
                roles,
                nonempty: true,
            } if roles.is_empty() => {
                Err(format!("{path}.roles: expected at least one role").into())
            }
            ChildContract::Types {
                types,
                nonempty: true,
            } if types.is_empty() => {
                Err(format!("{path}.types: expected at least one kind").into())
            }
            ChildContract::Sequence {
                arity_field: Some(key),
                ..
            } if !matches!(
                schema.required_field(key),
                Some(ContractShape::Array { .. })
            ) =>
            {
                Err(format!("{path}.arityField: expected a required array named {key}").into())
            }
            _ => Ok(()),
        }
    }
}

fn role(value: NodeRole) -> &'static str {
    match value {
        NodeRole::Block => "block",
        NodeRole::Inline => "inline",
        NodeRole::Structural => "structural",
        NodeRole::Opaque => "opaque",
    }
}

pub fn export(
    value: &NodeStructure,
    names: &HashMap<TypeId, String>,
) -> crate::Result<StructureContract> {
    let name = |payload: &markdown_ast::PayloadType| {
        names
            .get(&payload.id())
            .cloned()
            .ok_or_else(|| format!("unregistered structural payload: {}", payload.name()))
    };

    let parents = if let Some(types) = value.parent_types()? {
        let mut parents = types.iter().map(name).collect::<Result<Vec<_>, _>>()?;
        parents.sort_unstable();
        Some(parents)
    } else {
        None
    };

    let children = match &value.children {
        ChildStructure::Any => ChildContract::Any,
        ChildStructure::Leaf => ChildContract::Leaf,

        ChildStructure::Roles { roles, nonempty } => ChildContract::Roles {
            roles: roles.iter().copied().map(role).collect(),
            nonempty: *nonempty,
        },

        ChildStructure::Types { types, nonempty } => ChildContract::Types {
            types: types.iter().map(name).collect::<Result<_, _>>()?,
            nonempty: *nonempty,
        },

        ChildStructure::Sequence {
            prefix,
            rest,
            child_arity,
        } => ChildContract::Sequence {
            prefix: prefix.iter().map(name).collect::<Result<_, _>>()?,
            rest: name(rest)?,
            arity_field: child_arity.as_ref().map(|arity| arity.field),
        },
    };

    Ok(StructureContract {
        role: role(value.role),
        parents,
        children,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn child_arity_requires_an_array_through_payload_and_field_aliases() {
        let structure = StructureContract {
            role: "block",
            parents: None,
            children: ChildContract::Sequence {
                prefix: vec![],
                rest: "row".into(),
                arity_field: Some("columns"),
            },
        };

        let mut input = json!({
            "$ref": "#/$defs/Grid",
            "$defs": {
                "Grid": {
                    "type": "object", "additionalProperties": false,
                    "required": ["columns"],
                    "properties": {"columns": {"$ref": "#/$defs/Columns"}}
                },
                "Columns": {"type": "array", "items": {"type": "string"}}
            }
        });

        let validate = |value: &serde_json::Value| {
            let schema = ContractSchema::from_schema(value, "$", Some("Table")).unwrap();
            structure.validate(&schema, "table")
        };

        validate(&input).unwrap();
        input["$defs"]["Grid"]["required"] = json!([]);
        assert!(validate(&input).is_err());

        input["$defs"]["Grid"]["required"] = json!(["columns"]);
        input["$defs"]["Columns"] = json!({"type": "string"});
        let error = validate(&input).unwrap_err().to_string();
        assert!(error.contains("$.nodes.table.structure.children.arityField"));
    }
}
