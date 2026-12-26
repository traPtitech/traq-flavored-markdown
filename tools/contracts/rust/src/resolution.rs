use crate::{ContractDefinition, ContractSchema, ContractShape, Result};
use schemars::{JsonSchema, generate::Contract};
use serde_json::{Map, Value};
use std::collections::{BTreeMap, BTreeSet};

impl ContractSchema {
    pub fn of<T: JsonSchema>(contract: Contract, path: &str, name: Option<&str>) -> Result<Self> {
        let schema = schemars::generate::SchemaSettings::default()
            .with(|settings| settings.contract = contract)
            .into_generator()
            .into_root_schema_for::<T>();

        Self::from_schema(&serde_json::to_value(schema)?, path, name)
    }

    pub fn from_schema(schema: &Value, path: &str, name: Option<&str>) -> Result<Self> {
        let name = name
            .or_else(|| schema.get("title").and_then(Value::as_str))
            .ok_or_else(|| format!("{path}.title: missing contract name"))?;

        let definitions = match schema.get("$defs") {
            None => None,
            Some(Value::Object(definitions)) => Some(definitions),
            Some(_) => return Err(format!("{path}.$defs: expected an object").into()),
        };

        let mut resolver = Resolver {
            definitions,
            active: BTreeSet::new(),
            resolved: BTreeMap::new(),
        };

        let mut root = resolver.definition(path, name, schema)?;

        // Unused declarations still belong to a module, but confer no operation reachability.
        let mut referenced: BTreeSet<_> =
            resolver.resolved.keys().map(|s| (*s).to_owned()).collect();

        for (name, _) in definitions.into_iter().flatten() {
            resolver.follow(path, name)?;
        }

        if let Some(definition) = resolver.resolved.remove(name) {
            if matches!(&root.shape, ContractShape::Reference { name: target } if target == name) {
                root.shape = definition.shape;
                root.description = root.description.or(definition.description);
                referenced.remove(name);
            } else if definition != root {
                return Err(format!("{path}.$defs.{name}: conflicting contract {name}").into());
            }
        }

        // Preserve the source declaration order, independent of reference traversal order.
        let definitions = definitions
            .into_iter()
            .flatten()
            .filter_map(|(name, _)| resolver.resolved.remove(name.as_str()))
            .collect();

        Ok(Self {
            root,
            definitions,
            referenced,
        })
    }
}

pub(crate) struct Resolver<'a> {
    definitions: Option<&'a Map<String, Value>>,
    active: BTreeSet<&'a str>,
    resolved: BTreeMap<&'a str, ContractDefinition>,
}

impl<'a> Resolver<'a> {
    fn definition(
        &mut self,
        path: &str,
        name: &str,
        schema: &'a Value,
    ) -> Result<ContractDefinition> {
        if !name.starts_with(|c: char| c.is_ascii_uppercase())
            || !name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')
        {
            return Err(format!("{path}: invalid contract name {name:?}").into());
        }

        Ok(ContractDefinition {
            name: name.into(),
            description: description(schema, path)?,
            shape: self.shape(schema, path)?,
        })
    }

    fn follow(&mut self, path: &str, name: &'a str) -> Result<()> {
        if self.resolved.contains_key(name) {
            return Ok(());
        }

        if !self.active.insert(name) {
            return Err(format!("{path}: recursive reference to {name}").into());
        }

        let target = self
            .definitions
            .and_then(|defs| defs.get(name))
            .ok_or_else(|| format!("{path}: unresolved reference to {name}"))?;

        let definition = self.definition(&format!("{path}.$defs.{name}"), name, target)?;
        self.active.remove(name);
        self.resolved.insert(name, definition);
        Ok(())
    }

    pub(crate) fn reference(&mut self, reference: &'a Value, path: &str) -> Result<ContractShape> {
        let name = reference
            .as_str()
            .and_then(|value| value.strip_prefix("#/$defs/"))
            .ok_or_else(|| format!("{path}.$ref: expected a local reference"))?;
        self.follow(&format!("{path}.$ref"), name)?;
        Ok(ContractShape::Reference { name: name.into() })
    }

    pub(crate) fn target<'b>(&'b self, mut shape: &'b ContractShape) -> &'b ContractShape {
        while let ContractShape::Reference { name } = shape {
            shape = &self.resolved[name.as_str()].shape;
        }

        shape
    }
}

pub(crate) fn description(schema: &Value, path: &str) -> Result<Option<String>> {
    schema
        .get("description")
        .map(|value| {
            value
                .as_str()
                .map(str::to_owned)
                .ok_or_else(|| format!("{path}.description: expected a string").into())
        })
        .transpose()
}

/// A module can use one normalized declaration in several independently resolved schemas.
#[derive(Default)]
pub(crate) struct SchemaModule<'a> {
    declarations: BTreeMap<&'a str, (String, &'a ContractDefinition)>,
}

impl<'a> SchemaModule<'a> {
    pub(crate) fn register(&mut self, path: &str, schema: &'a ContractSchema) -> Result<()> {
        for definition in std::iter::once(schema.root()).chain(schema.definitions()) {
            let name = definition.name.as_str();

            if let Some((original, previous)) = self.declarations.get(name) {
                if *previous != definition {
                    return Err(
                        format!("{path}: conflicting contract {name} from {original}").into(),
                    );
                }
            } else {
                self.declarations.insert(name, (path.into(), definition));
            }
        }

        Ok(())
    }
}
