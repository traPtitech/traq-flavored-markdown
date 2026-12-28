use super::Catalog;
use markdown_parser::{BuildError, CompiledRules, GrammarBuilder};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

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

fn missing(element: &str) -> BuildError {
    BuildError::Missing {
        element: element.into(),
    }
}
