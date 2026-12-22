use super::{Catalog, GroupSpec, PluginId, PluginSpec, RuleSpec};
use serde::Serialize;

/// Available order and variant names travel across hosts. IDs are catalog-local.
#[derive(Serialize)]
#[cfg_attr(feature = "contracts", derive(schemars::JsonSchema))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GrammarCatalog {
    pub orders: Vec<String>,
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
    pub variants: Vec<String>,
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
                    variants: catalog.variant_names(id),
                })
            })
            .collect();

        Self {
            orders: catalog.order_names(),
            groups: description.groups,
            plugins: description.plugins,
            rules: description.rules,
            plugin_exports,
        }
    }
}
