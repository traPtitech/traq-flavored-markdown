use super::Catalog;
use markdown_parser::{
    BuildError, CompiledRules, GrammarBuilder, ParsePhase, SyntaxPlugin, rules::SyntaxRule,
};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashSet};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "contracts", derive(schemars::JsonSchema))]
pub struct PluginSelection {
    pub plugin: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub variant: Option<String>,
}

/// A portable selection. The profile fixes the order independently of registration IDs.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "contracts", derive(schemars::JsonSchema))]
pub struct GrammarConfiguration {
    pub order: String,
    pub plugins: Vec<PluginSelection>,
}

#[derive(Debug)]
pub enum GrammarConfigurationError {
    Order(String),
    Selection { index: usize, cause: BuildError },
    Limit { limit: usize, actual: usize },
    Build(BuildError),
}

impl std::fmt::Display for GrammarConfigurationError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Order(name) => write!(f, "unknown rule order {name}"),
            Self::Selection { index, cause } => {
                write!(f, "invalid plugin at index {index}: {cause}")
            }
            Self::Limit { .. } => f.write_str("grammar configuration limit exceeded"),
            Self::Build(cause) => cause.fmt(f),
        }
    }
}

impl std::error::Error for GrammarConfigurationError {
    fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
        match self {
            Self::Selection { cause, .. } | Self::Build(cause) => Some(cause),
            Self::Order(_) | Self::Limit { .. } => None,
        }
    }
}

impl GrammarConfiguration {
    pub fn compile(&self, catalog: &Catalog) -> Result<CompiledRules, GrammarConfigurationError> {
        self.builder(catalog)?
            .build()
            .map_err(GrammarConfigurationError::Build)
    }

    pub fn builder(&self, catalog: &Catalog) -> Result<GrammarBuilder, GrammarConfigurationError> {
        use GrammarConfigurationError as Error;

        const MAX_PLUGINS: usize = 256;
        if self.plugins.len() > MAX_PLUGINS {
            return Err(Error::Limit {
                limit: MAX_PLUGINS,
                actual: self.plugins.len(),
            });
        }

        let order = catalog
            .order(&self.order)
            .ok_or_else(|| Error::Order(self.order.clone()))?;
        let mut selected = BTreeMap::new();

        for (index, selection) in self.plugins.iter().enumerate() {
            let name = selection.plugin.as_str();
            let id = catalog
                .plugin_export(name)
                .ok_or_else(|| Error::Selection {
                    index,
                    cause: missing(name),
                })?;
            let plugin = match &selection.variant {
                None => catalog.registered_plugin(id),
                Some(variant) => catalog.variant(id, variant),
            }
            .ok_or_else(|| Error::Selection {
                index,
                cause: missing(&format!(
                    "{name} variant {}",
                    selection.variant.as_deref().unwrap_or_default()
                )),
            })?;

            if selected.insert(name, plugin).is_some() {
                return Err(Error::Selection {
                    index,
                    cause: BuildError::Duplicate {
                        element: name.into(),
                    },
                });
            }
        }

        order.builder(&selected).map_err(Error::Build)
    }
}

/// Each phase lists the complete precedence for a profile, including optional plugins.
#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RuleOrder {
    pub block: Vec<String>,
    pub inline: Vec<String>,
    pub text: Vec<String>,
}

impl RuleOrder {
    fn paths(&self) -> impl Iterator<Item = (ParsePhase, &str)> {
        [
            (ParsePhase::Block, &self.block),
            (ParsePhase::Inline, &self.inline),
            (ParsePhase::Text, &self.text),
        ]
        .into_iter()
        .flat_map(|(phase, paths)| paths.iter().map(move |path| (phase, path.as_str())))
    }

    pub(super) fn validate(&self, catalog: &Catalog) -> Result<(), BuildError> {
        let mut seen = HashSet::new();

        for (phase, path) in self.paths() {
            if !seen.insert((phase, path)) {
                return Err(BuildError::Duplicate {
                    element: path.into(),
                });
            }

            let (owner, _) = split(path)?;
            let plugin = catalog
                .plugin_export(owner)
                .and_then(|id| catalog.registered_plugin(id))
                .ok_or_else(|| missing(owner))?;
            resolve(plugin, path, phase)?;
        }

        Ok(())
    }

    fn builder(
        &self,
        selected: &BTreeMap<&str, &SyntaxPlugin>,
    ) -> Result<GrammarBuilder, BuildError> {
        let mut builder = GrammarBuilder::new();
        for plugin in selected.values() {
            builder.add(plugin)?;
        }

        let mut order = Vec::with_capacity(builder.rule_count());

        for (phase, path) in self.paths() {
            let (owner, _) = split(path)?;
            if let Some(plugin) = selected.get(owner) {
                order.push(resolve(plugin, path, phase)?.clone());
            }
        }

        builder.reorder(&order)?;
        Ok(builder)
    }
}

fn split(path: &str) -> Result<(&str, &str), BuildError> {
    path.rsplit_once('/').ok_or_else(|| missing(path))
}

fn resolve<'a>(
    plugin: &'a SyntaxPlugin,
    path: &str,
    phase: ParsePhase,
) -> Result<&'a SyntaxRule, BuildError> {
    let (_, name) = split(path)?;
    let mut rules = plugin
        .rules()
        .iter()
        .filter(|rule| rule.phase() == phase && rule.name() == Some(name));
    let rule = rules.next().ok_or_else(|| missing(path))?;

    if rules.next().is_some() {
        return Err(BuildError::Duplicate {
            element: path.into(),
        });
    }

    Ok(rule)
}

fn missing(element: &str) -> BuildError {
    BuildError::Missing {
        element: element.into(),
    }
}
