use super::{Catalog, GroupId, PluginId, RuleId};

use crate::Grammar;
use crate::GrammarBuilder;
use crate::grammar::BuildError;
use crate::grammar::SyntaxPlugin;

use markdown_definitions::{PluginDeclaration as Declaration, RegistrationHandle};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "contracts", derive(schemars::JsonSchema))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GroupSpec {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub parent: Option<GroupId>,
    pub name: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "contracts", derive(schemars::JsonSchema))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PluginSpec {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub group: Option<GroupId>,
    pub name: String,
    pub rules: Vec<RuleId>,
    /// The catalog plugin supplying ordinary-text construction.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub text_provider: Option<PluginId>,
    /// The catalog plugin supplying block-sequence behavior.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub block_policy: Option<PluginId>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "contracts", derive(schemars::JsonSchema))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Composition {
    pub groups: Vec<GroupSpec>,
    pub plugins: Vec<PluginSpec>,
    pub order: Vec<RuleId>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
#[non_exhaustive]
pub enum CompositionError {
    InvalidDefinition { reason: &'static str },
    Registration(BuildError),
}

impl From<BuildError> for CompositionError {
    fn from(error: BuildError) -> Self {
        Self::Registration(error)
    }
}

impl std::fmt::Display for CompositionError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::InvalidDefinition { reason } => write!(f, "invalid grammar definition: {reason}"),
            Self::Registration(_) => f.write_str("grammar registration failed"),
        }
    }
}

impl std::error::Error for CompositionError {
    fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
        match self {
            Self::InvalidDefinition { .. } => None,
            Self::Registration(error) => Some(error),
        }
    }
}

fn invalid(reason: &'static str) -> CompositionError {
    CompositionError::InvalidDefinition { reason }
}

impl Catalog {
    pub fn build(&self, spec: &Composition) -> Result<Grammar, CompositionError> {
        let (builder, _) = self.composition_builder(spec)?;
        Ok(builder.build()?)
    }

    pub(super) fn composition_builder(
        &self,
        spec: &Composition,
    ) -> Result<(GrammarBuilder, Vec<RegistrationHandle>), CompositionError> {
        // Bound configuration work independently of message parsing.
        if spec.groups.len() > 256 || spec.plugins.len() > 256 || spec.order.len() > 4096 {
            return Err(invalid("composition limit exceeded"));
        }

        let groups = self.compose_groups(spec)?;
        let mut builder = GrammarBuilder::new();
        let mut registrations = Vec::with_capacity(spec.plugins.len());

        for plugin in &spec.plugins {
            registrations.push(builder.add(&self.compose_plugin(plugin, &groups)?)?);
        }

        self.apply_rule_order(spec, &mut builder)?;
        Ok((builder, registrations))
    }

    fn compose_groups(
        &self,
        spec: &Composition,
    ) -> Result<Vec<crate::grammar::PluginGroup>, CompositionError> {
        let mut groups: Vec<(crate::grammar::PluginGroup, usize)> = vec![];

        for group in &spec.groups {
            let name = &group.name;

            let (parent, depth) = if let Some(parent) = group.parent {
                let (group, depth) = groups
                    .get(parent.0)
                    .ok_or_else(|| invalid("namespace parent must precede child"))?;

                (Some(group), depth + 1)
            } else {
                (None, 1)
            };

            if depth > 64 {
                return Err(invalid("namespace depth limit exceeded"));
            }

            // Later edits can add catalog plugins to a namespace in the composition.
            let value = self
                .registered_groups()
                .find(|candidate| {
                    candidate.name() == name
                        && candidate.parent() == parent
                        && !groups.iter().any(|(existing, _)| existing == *candidate)
                })
                .cloned()
                .unwrap_or_else(|| match parent {
                    Some(parent) => parent.group(name),
                    None => Declaration::group(name),
                });

            groups.push((value, depth));
        }

        Ok(groups.into_iter().map(|(group, _)| group).collect())
    }

    fn compose_plugin(
        &self,
        spec: &PluginSpec,
        groups: &[crate::grammar::PluginGroup],
    ) -> Result<SyntaxPlugin, CompositionError> {
        let name = &spec.name;

        let declaration = match spec.group {
            Some(index) => groups
                .get(index.0)
                .ok_or_else(|| invalid("unknown namespace"))?
                .plugin(name),

            None => Declaration::new(name),
        };

        let mut plugin = SyntaxPlugin::new(&declaration);

        if spec.rules.len() > 4096 {
            return Err(invalid("rule limit exceeded"));
        }

        for &index in &spec.rules {
            plugin.add(
                self.registered_rule(index)
                    .ok_or_else(|| invalid("unknown rule"))?
                    .clone(),
            );
        }

        if let Some(index) = spec.text_provider {
            let source = self
                .registered_plugin(index)
                .ok_or_else(|| invalid("unknown text provider"))?;

            plugin.inherit_text_from(source)?;
        }

        if let Some(index) = spec.block_policy {
            let source = self
                .registered_plugin(index)
                .ok_or_else(|| invalid("unknown block policy"))?;

            plugin.inherit_block_policy_from(source)?;
        }

        Ok(plugin)
    }

    fn apply_rule_order(
        &self,
        spec: &Composition,
        builder: &mut GrammarBuilder,
    ) -> Result<(), CompositionError> {
        if spec.order.len() != builder.rules().count() {
            return Err(invalid("incomplete rule order"));
        }

        let mut seen = HashSet::new();
        let mut ordered = vec![];

        for &index in &spec.order {
            if !seen.insert(index) {
                return Err(invalid("duplicate ordered rule"));
            }

            let rule = self
                .registered_rule(index)
                .ok_or_else(|| invalid("unknown ordered rule"))?;

            let entry = builder
                .rules()
                .find(|r| r.same(rule))
                .ok_or_else(|| invalid("ordered rule is not registered"))?;

            ordered.push(entry.clone());
        }

        builder.reorder(&ordered)?;
        Ok(())
    }
}
