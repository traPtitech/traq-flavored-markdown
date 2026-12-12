use super::{
    Catalog, Composition, CompositionError, GrammarRecipe, GroupSpec, PluginId, PluginSpec, RuleId,
    RuleSpec,
};
use crate::{Grammar, GrammarBuilder, rules::Contribution};
use markdown_definitions::RegistrationHandle;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Deserialize, Serialize)]
#[cfg_attr(feature = "contracts", derive(schemars::JsonSchema))]
#[serde(tag = "type", rename_all = "camelCase", deny_unknown_fields)]
pub enum GrammarBase {
    Empty {},
    Composition { composition: Composition },
    Recipe { recipe: GrammarRecipe },
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[cfg_attr(feature = "contracts", derive(schemars::JsonSchema))]
#[serde(tag = "type", rename_all = "camelCase", deny_unknown_fields)]
pub enum GrammarEdit {
    AddPlugin { plugin: String },
    RemovePlugin { plugin: String },
    MoveRuleBefore { rule: RuleId, anchor: RuleId },
    SetRuleOrder { order: Vec<RuleId> },
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[cfg_attr(feature = "contracts", derive(schemars::JsonSchema))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GrammarConfiguration {
    pub base: GrammarBase,
    pub edits: Vec<GrammarEdit>,
}

/// A snapshot of the available building blocks. IDs are local to this catalog.
#[derive(Serialize)]
#[cfg_attr(feature = "contracts", derive(schemars::JsonSchema))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GrammarCatalog {
    pub groups: Vec<GroupSpec>,
    pub plugins: Vec<PluginSpec>,
    pub rules: Vec<RuleSpec>,
    pub plugin_exports: Vec<PluginExport>,
}

#[derive(Serialize)]
#[cfg_attr(feature = "contracts", derive(schemars::JsonSchema))]
#[serde(deny_unknown_fields)]
pub struct PluginExport {
    pub group: String,
    pub member: String,
    pub id: PluginId,
}

impl From<&Catalog> for GrammarCatalog {
    fn from(catalog: &Catalog) -> Self {
        let description = catalog.describe();
        let plugin_exports = description
            .exports
            .plugins
            .into_iter()
            .flat_map(|(group, members)| {
                members.into_iter().map(move |(member, id)| PluginExport {
                    group: group.clone(),
                    member,
                    id,
                })
            })
            .collect();

        Self {
            groups: description.groups,
            plugins: description.plugins,
            rules: description.rules,
            plugin_exports,
        }
    }
}

#[derive(Debug)]
pub enum GrammarConfigurationError {
    Base(CompositionError),
    Edit {
        index: usize,
        cause: CompositionError,
    },
    Limit,
    Build(crate::grammar::BuildError),
}

impl GrammarConfiguration {
    pub fn compile(&self, catalog: &Catalog) -> Result<Grammar, GrammarConfigurationError> {
        use GrammarConfigurationError as Error;

        if self.edits.len() > 256 {
            return Err(Error::Limit);
        }

        let mut registrations = Vec::new();
        let mut builder = match &self.base {
            GrammarBase::Empty {} => GrammarBuilder::new(),
            GrammarBase::Recipe { recipe } => {
                if recipe.plugins.len() > 256 || recipe.before.len() > 4096 {
                    return Err(Error::Limit);
                }

                let builder = recipe
                    .builder(|name| {
                        catalog
                            .plugin_export(name)
                            .and_then(|id| catalog.registered_plugin(id))
                    })
                    .map_err(|cause| Error::Base(cause.into()))?;

                for name in &recipe.plugins {
                    if let Some((id, handle)) = catalog.plugin_export(name).and_then(|id| {
                        let plugin = catalog.registered_plugin(id)?;
                        Some((id, builder.registration(plugin)?))
                    }) {
                        registrations.push((id, handle));
                    }
                }

                builder
            }
            GrammarBase::Composition { composition } => {
                let (builder, handles) = catalog
                    .composition_builder(composition)
                    .map_err(Error::Base)?;

                registrations.extend(composition.plugins.iter().zip(handles).filter_map(
                    |(plugin, handle)| {
                        catalog
                            .identify_plugin(plugin, &composition.groups)
                            .map(|id| (id, handle))
                    },
                ));

                builder
            }
        };

        for (index, edit) in self.edits.iter().enumerate() {
            edit.apply(catalog, &mut builder, &mut registrations)
                .map_err(|cause| Error::Edit { index, cause })?;
        }

        builder.build().map_err(Error::Build)
    }
}

impl GrammarEdit {
    fn apply(
        &self,
        catalog: &Catalog,
        builder: &mut GrammarBuilder,
        registrations: &mut Vec<(PluginId, RegistrationHandle)>,
    ) -> Result<(), CompositionError> {
        let plugin = |name: &str| {
            catalog
                .plugin_export(name)
                .ok_or_else(|| invalid("unknown plugin"))
        };
        let rule = |id| {
            catalog
                .registered_rule(id)
                .ok_or_else(|| invalid("unknown rule"))
        };

        match self {
            Self::AddPlugin { plugin: name } => {
                let id = plugin(name)?;
                if registrations
                    .iter()
                    .any(|(registered, _)| *registered == id)
                {
                    return Err(invalid("plugin is already registered"));
                }

                let syntax = catalog
                    .registered_plugin(id)
                    .ok_or_else(|| invalid("unknown plugin"))?;
                registrations.push((id, builder.add(syntax)?));
            }

            Self::RemovePlugin { plugin: name } => {
                let id = plugin(name)?;
                let mut matches = registrations
                    .iter()
                    .enumerate()
                    .filter(|(_, (registered, _))| *registered == id);
                let (index, (_, handle)) = matches
                    .next()
                    .ok_or_else(|| invalid("plugin is not registered"))?;

                if matches.next().is_some() {
                    return Err(invalid("plugin registration is ambiguous"));
                }

                builder.remove(handle)?;
                registrations.remove(index);
            }

            Self::MoveRuleBefore { rule: id, anchor } => {
                match (rule(*id)?, rule(*anchor)?) {
                    (Contribution::Inline(rule), Contribution::Inline(anchor)) => {
                        builder.before(rule, anchor)?
                    }
                    (Contribution::Block(rule), Contribution::Block(anchor)) => {
                        builder.before(rule, anchor)?
                    }
                    (Contribution::Text(rule), Contribution::Text(anchor)) => {
                        builder.before(rule, anchor)?
                    }
                    _ => return Err(invalid("rules have different phases")),
                };
            }

            Self::SetRuleOrder { order } => {
                if order.len() != builder.rules().count() {
                    return Err(invalid("incomplete rule order"));
                }

                let order = order
                    .iter()
                    .map(|&id| rule(id).cloned())
                    .collect::<Result<Vec<_>, _>>()?;
                builder.reorder(&order)?;
            }
        }

        Ok(())
    }
}

fn invalid(reason: &'static str) -> CompositionError {
    CompositionError::InvalidDefinition { reason }
}
