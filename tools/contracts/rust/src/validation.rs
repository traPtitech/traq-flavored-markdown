use crate::{
    AbiContract, ArtifactContract, CoreContract, Direction, NodeContract, NodeManifest,
    OperationSchema, ParserContract, Result, resolution::SchemaModule,
};
use serde::Serialize;
use std::collections::{BTreeMap, BTreeSet};

/// Validate a complete export after registration and before opening the output file.
pub trait ExportContract: Serialize {
    fn validate(&self) -> Result<()>;
}

impl ExportContract for CoreContract {
    fn validate(&self) -> Result<()> {
        for (name, value) in [
            ("sourceBytes", self.limits.source_bytes),
            ("payloadBytes", self.limits.payload_bytes),
            ("nodes", self.limits.nodes),
            ("depth", self.limits.depth),
        ] {
            if value == 0 {
                return Err(format!("$.limits.{name}: expected a positive limit").into());
            }
        }

        Ok(())
    }
}

impl ExportContract for NodeManifest {
    fn validate(&self) -> Result<()> {
        validate_nodes(&self.nodes)
    }
}

pub(crate) fn validate_nodes(nodes: &BTreeMap<String, NodeContract>) -> Result<()> {
    let mut groups = BTreeMap::<_, SchemaModule<'_>>::new();

    for (kind, node) in nodes {
        let path = format!("$.nodes.{kind}.schema");
        node.structure.validate(&node.schema, kind)?;
        let module = groups.entry(&node.group).or_default();
        module.register(&path, &node.schema)?;
    }

    Ok(())
}

impl ExportContract for ParserContract {
    fn validate(&self) -> Result<()> {
        validate_protocol(&self.abi, &self.schemas, "schemas")
    }
}

impl<Limits: Serialize, SourceText: Serialize> ExportContract
    for ArtifactContract<Limits, SourceText>
{
    fn validate(&self) -> Result<()> {
        let mut processing = BTreeSet::new();

        for (index, &name) in self.processing_operations.iter().enumerate() {
            if !self.abi.operations.contains_key(name) || !processing.insert(name) {
                return Err(format!(
                    "$.processingOperations[{index}]: unknown or duplicate operation {name}"
                )
                .into());
            }
        }

        validate_protocol(&self.abi, &self.processing, "processing")
    }
}

fn validate_protocol(
    abi: &AbiContract,
    schemas: &BTreeMap<String, OperationSchema>,
    field: &str,
) -> Result<()> {
    if abi.error.root().name != "Error" {
        return Err("$.abi.error.name: expected Error".into());
    }

    let mut module = SchemaModule::default();

    for (name, registration) in schemas {
        let path = format!("$.{field}.{name}");
        if registration.schema.root().name != *name {
            return Err(format!("{path}.name: expected {name}").into());
        }

        if registration.directions.is_empty() {
            return Err(format!("{path}.directions: missing direction").into());
        }

        module.register(&path, &registration.schema)?;
    }

    let mut reached = BTreeSet::new();
    let mut visit = |path: String, name: &str, direction: Direction| -> Result<()> {
        let Some((root, registration)) = schemas.get_key_value(name) else {
            return Err(format!("{path}: unregistered operation schema {name}").into());
        };

        if !registration.directions.contains(&direction) {
            return Err(
                format!("{path}: expected a registered {direction:?} schema, got {name}").into(),
            );
        }

        reached.insert((root, direction));

        for helper in &registration.schema.referenced {
            if let Some(registered) = schemas.get(helper) {
                if !registered.directions.contains(&direction) {
                    return Err(format!(
                        "$.{field}.{helper}.directions: expected {direction:?} via {path}"
                    )
                    .into());
                }

                reached.insert((helper, direction));
            }
        }

        Ok(())
    };

    for (name, operation) in &abi.operations {
        let path = format!("$.abi.operations.{name}");
        operation.validate(&path, &abi.exports)?;

        if let Some(request) = &operation.request_schema {
            visit(format!("{path}.requestSchema"), request, Direction::Request)?;
        }

        if let Some(response) = &operation.response_schema {
            visit(
                format!("{path}.responseSchema"),
                response,
                Direction::Response,
            )?;
        }

        for (kind, projection) in &operation.projections {
            let path = format!("{path}.projections.{kind}");
            if let Some(options) = &projection.options {
                visit(format!("{path}.options"), options, Direction::Request)?;
            }
            visit(
                format!("{path}.result"),
                &projection.result,
                Direction::Response,
            )?;
        }
    }

    for (name, registration) in schemas {
        for &direction in &registration.directions {
            if !reached.contains(&(name, direction)) {
                return Err(format!(
                    "$.{field}.{name}: unreachable {direction:?} operation schema"
                )
                .into());
            }
        }
    }

    Ok(())
}
