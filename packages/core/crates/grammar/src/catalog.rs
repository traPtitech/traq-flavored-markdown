mod builder;
pub use builder::CatalogBuilder;

use super::{CatalogExports, GroupId, PluginId, RuleId, RuleOrder};
use markdown_parser::SyntaxPlugin;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap};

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

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "contracts", derive(schemars::JsonSchema))]
#[serde(deny_unknown_fields)]
pub struct RuleSpec {
    pub name: Option<String>,
    pub phase: markdown_parser::ParsePhase,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "contracts", derive(schemars::JsonSchema))]
#[serde(deny_unknown_fields)]
pub struct PresetSpec {
    pub description: String,
    pub plugins: Vec<PluginId>,
    pub order: Vec<RuleId>,
}

/// Immutable syntax implementations and validated profile orders.
pub struct Catalog {
    description: CatalogDescription,
    plugins: Vec<SyntaxPlugin>,
    variants: HashMap<PluginId, BTreeMap<String, SyntaxPlugin>>,
    orders: BTreeMap<String, RuleOrder>,
}

impl Catalog {
    pub fn describe(&self) -> &CatalogDescription {
        &self.description
    }

    pub fn exports(&self) -> &CatalogExports {
        &self.description.exports
    }

    pub(super) fn registered_plugin(&self, id: PluginId) -> Option<&SyntaxPlugin> {
        self.plugins.get(id.0)
    }

    pub(super) fn plugin_export(&self, name: &str) -> Option<PluginId> {
        let (group, member) = name.split_once('/')?;
        self.exports().plugins.get(group)?.get(member).copied()
    }

    pub(super) fn order(&self, name: &str) -> Option<&RuleOrder> {
        self.orders.get(name)
    }

    pub(super) fn variant(&self, id: PluginId, name: &str) -> Option<&SyntaxPlugin> {
        self.variants.get(&id)?.get(name)
    }

    pub(super) fn variant_names(&self, id: PluginId) -> Vec<String> {
        self.variants
            .get(&id)
            .into_iter()
            .flat_map(|variants| variants.keys().cloned())
            .collect()
    }

    pub(super) fn order_names(&self) -> Vec<String> {
        self.orders.keys().cloned().collect()
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogDescription {
    pub groups: Vec<GroupSpec>,
    pub plugins: Vec<PluginSpec>,
    pub rules: Vec<RuleSpec>,
    pub presets: Vec<PresetSpec>,
    pub exports: CatalogExports,
}
