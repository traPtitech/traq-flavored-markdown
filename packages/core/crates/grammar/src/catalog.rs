mod builder;
pub use builder::{CatalogBuilder, PluginRegistration};

use super::{CatalogGroupIndex, CatalogPluginIndex, CatalogRuleIndex, order::ResolvedOrder};
use markdown_parser::{BuildError, SyntaxPlugin};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "contracts", derive(schemars::JsonSchema))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GroupSpec {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub parent: Option<CatalogGroupIndex>,
    pub name: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "contracts", derive(schemars::JsonSchema))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PluginSpec {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub group: Option<CatalogGroupIndex>,
    pub name: String,
    pub rules: Vec<CatalogRuleIndex>,
    /// The catalog plugin supplying ordinary-text construction.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub text_provider: Option<CatalogPluginIndex>,
    /// The catalog plugin supplying block-sequence behavior.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub block_policy: Option<CatalogPluginIndex>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "contracts", derive(schemars::JsonSchema))]
#[serde(deny_unknown_fields)]
pub struct RuleSpec {
    pub name: Option<String>,
    pub phase: markdown_parser::ParsePhase,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CatalogExports {
    pub plugins: BTreeMap<String, BTreeMap<String, CatalogPluginIndex>>,
}

struct RegisteredPlugin {
    default: SyntaxPlugin,
    variants: BTreeMap<String, SyntaxPlugin>,
}

/// Immutable syntax implementations and validated profile orders.
pub struct Catalog {
    description: CatalogDescription,
    plugins: Vec<RegisteredPlugin>,
    orders: BTreeMap<String, ResolvedOrder>,
}

impl Catalog {
    pub fn describe(&self) -> &CatalogDescription {
        &self.description
    }

    pub fn exports(&self) -> &CatalogExports {
        &self.description.exports
    }

    pub(super) fn resolve(
        &self,
        name: &str,
        variant: Option<&str>,
    ) -> Result<(CatalogPluginIndex, &SyntaxPlugin), BuildError> {
        let id = name
            .split_once('/')
            .and_then(|(group, member)| self.exports().plugins.get(group)?.get(member).copied())
            .ok_or_else(|| BuildError::Missing {
                element: name.into(),
            })?;

        let plugin = &self.plugins[id.index()];
        let implementation = match variant {
            None => &plugin.default,
            Some(key) => plugin
                .variants
                .get(key)
                .ok_or_else(|| BuildError::Missing {
                    element: format!("{name} variant {key}"),
                })?,
        };

        Ok((id, implementation))
    }

    pub(super) fn order(&self, name: &str) -> Option<&ResolvedOrder> {
        self.orders.get(name)
    }

    pub(super) fn variant_names(&self, id: CatalogPluginIndex) -> Vec<String> {
        self.plugins[id.index()].variants.keys().cloned().collect()
    }

    pub(super) fn order_names(&self) -> Vec<String> {
        self.orders.keys().cloned().collect()
    }
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogDescription {
    pub groups: Vec<GroupSpec>,
    pub plugins: Vec<PluginSpec>,
    pub rules: Vec<RuleSpec>,
    pub exports: CatalogExports,
}
