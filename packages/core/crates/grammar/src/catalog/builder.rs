use super::{Catalog, CatalogDescription, GroupSpec, PluginSpec, RegisteredPlugin, RuleSpec};
use crate::{CatalogExports, CatalogGroupIndex, CatalogPluginIndex, CatalogRuleIndex, RuleOrder};
use markdown_parser::{
    BuildError, GrammarBuilder, ParsePhase, SyntaxPlugin, grammar::PluginGroup, rules::SyntaxRule,
};
use std::collections::{BTreeMap, HashSet};

/// Collects implementations and profile orders before resolving their references.
#[derive(Default)]
pub struct CatalogBuilder {
    orders: BTreeMap<String, RuleOrder>,
    groups: Vec<(PluginGroup, GroupSpec)>,
    plugins: Vec<(RegisteredPlugin, PluginSpec)>,
    rules: Vec<SyntaxRule>,
    exports: CatalogExports,
}

impl CatalogBuilder {
    pub fn new() -> Self {
        Self::default()
    }

    fn group(&mut self, group: &PluginGroup) -> CatalogGroupIndex {
        if let Some(index) = self.groups.iter().position(|(g, _)| g == group) {
            return CatalogGroupIndex(index);
        }

        let parent = group.parent().map(|parent| self.group(parent));
        let spec = GroupSpec {
            parent,
            name: group.name().to_owned(),
        };

        self.groups.push((group.clone(), spec));
        CatalogGroupIndex(self.groups.len() - 1)
    }

    fn plugin(&mut self, plugin: &SyntaxPlugin) -> CatalogPluginIndex {
        if let Some(index) = self
            .plugins
            .iter()
            .position(|(entry, _)| entry.default.same(plugin))
        {
            return CatalogPluginIndex(index);
        }

        let group = plugin.namespace().map(|group| self.group(group));
        let rules = plugin.rules().iter().map(|rule| self.rule(rule)).collect();

        let id = CatalogPluginIndex(self.plugins.len());
        let spec = PluginSpec {
            group,
            name: plugin.name().to_owned(),
            rules,
            text_provider: plugin.has_text_provider().then_some(id),
            block_policy: plugin.has_block_policy().then_some(id),
        };

        let entry = RegisteredPlugin {
            default: plugin.clone(),
            variants: BTreeMap::new(),
        };

        self.plugins.push((entry, spec));
        id
    }

    pub fn export_plugin(
        &mut self,
        group: &str,
        member: &str,
        plugin: &SyntaxPlugin,
    ) -> Result<PluginRegistration<'_>, BuildError> {
        if [group, member]
            .iter()
            .any(|part| part.is_empty() || part.contains('/'))
        {
            return Err(BuildError::Missing {
                element: format!("plugin export component in {group}/{member}"),
            });
        }

        if self
            .exports
            .plugins
            .get(group)
            .is_some_and(|members| members.contains_key(member))
        {
            return Err(BuildError::Duplicate {
                element: format!("plugin export {group}/{member}"),
            });
        }

        let id = self.plugin(plugin);
        self.exports
            .plugins
            .entry(group.into())
            .or_default()
            .insert(member.into(), id);

        let (entry, _) = &mut self.plugins[id.index()];
        Ok(PluginRegistration {
            default: &entry.default,
            variants: &mut entry.variants,
        })
    }

    fn rule(&mut self, rule: &SyntaxRule) -> CatalogRuleIndex {
        if let Some(index) = self
            .rules
            .iter()
            .position(|registered| registered.same(rule) && registered.key() == rule.key())
        {
            return CatalogRuleIndex(index);
        }

        let id = CatalogRuleIndex(self.rules.len());
        self.rules.push(rule.clone());
        id
    }

    pub fn register_order(&mut self, name: &str, order: RuleOrder) -> Result<(), BuildError> {
        if name.is_empty() {
            return Err(BuildError::Missing {
                element: "rule order name".into(),
            });
        }

        if self.orders.contains_key(name) {
            return Err(BuildError::Duplicate {
                element: name.into(),
            });
        }

        self.orders.insert(name.into(), order);
        Ok(())
    }

    /// Resolve orders after all plugins have been registered, in any order.
    pub fn build(mut self) -> Result<Catalog, BuildError> {
        let registered = self.validate_exports()?;

        let mut orders = BTreeMap::new();
        let requirements =
            crate::order::required_rules(self.plugins.iter().map(|(entry, _)| &entry.default))?;

        for (name, order) in std::mem::take(&mut self.orders) {
            orders.insert(name, order.resolve(&registered, &requirements)?);
        }

        for plugin in registered.plugins() {
            self.plugin(plugin);
        }

        let (plugins, specs) = self.plugins.into_iter().unzip();
        let description = CatalogDescription {
            groups: self.groups.into_iter().map(|(_, spec)| spec).collect(),
            plugins: specs,
            rules: self
                .rules
                .iter()
                .map(|rule| RuleSpec {
                    name: rule.key().map(|(_, name)| name.to_owned()),
                    phase: rule.phase(),
                })
                .collect(),
            exports: self.exports,
        };

        Ok(Catalog {
            description,
            plugins,
            orders,
        })
    }

    fn validate_exports(&self) -> Result<GrammarBuilder, BuildError> {
        let mut registered = GrammarBuilder::new();

        for (group, members) in &self.exports.plugins {
            for (member, id) in members {
                let path = format!("{group}/{member}");
                let (RegisteredPlugin { default, variants }, _) = &self.plugins[id.index()];
                let contract = plugin_contract(default, &path)?;
                registered.add(default)?;

                // All variants share one public rule order and provider description.
                for (name, variant) in variants {
                    if plugin_contract(variant, &path)? != contract
                        || !has_same_providers(default, variant)
                    {
                        return Err(BuildError::Missing {
                            element: format!(
                                "matching rules and providers for {path} variant {name}"
                            ),
                        });
                    }
                }
            }
        }

        // Shared providers participate in rule orders without becoming selectable exports.
        for provider in registered
            .plugins()
            .filter(|plugin| registered.registration(plugin).is_none())
        {
            if let Some(first) = provider.rules().first() {
                let (path, _) = first.key().ok_or_else(|| BuildError::Missing {
                    element: format!("public rule ID for provider {}", provider.name()),
                })?;

                plugin_contract(provider, path)?;
            }
        }

        Ok(registered)
    }
}

/// A mutable registration bound to the export that owns its variants.
pub struct PluginRegistration<'a> {
    default: &'a SyntaxPlugin,
    variants: &'a mut BTreeMap<String, SyntaxPlugin>,
}

impl PluginRegistration<'_> {
    pub fn variant(&mut self, name: &str, syntax: &SyntaxPlugin) -> Result<(), BuildError> {
        if !syntax.same_declaration(self.default) || name.is_empty() {
            return Err(BuildError::Missing {
                element: format!("variant {name} of {}", self.default.name()),
            });
        }

        if self.variants.contains_key(name) {
            return Err(BuildError::Duplicate {
                element: name.into(),
            });
        }

        self.variants.insert(name.into(), syntax.clone());
        Ok(())
    }
}

fn has_same_providers(left: &SyntaxPlugin, right: &SyntaxPlugin) -> bool {
    left.requirements().len() == right.requirements().len()
        && left.requirements().iter().all(|provider| {
            right
                .requirements()
                .iter()
                .any(|other| provider.same(other))
        })
}

#[derive(PartialEq, Eq)]
struct PluginContract {
    rules: HashSet<(ParsePhase, &'static str)>,
    fallback: Option<&'static str>,
    text_provider: bool,
    block_policy: bool,
}

fn plugin_contract(plugin: &SyntaxPlugin, path: &str) -> Result<PluginContract, BuildError> {
    plugin.validate_rule_names()?;

    let mut rules = HashSet::new();
    let mut fallback = None;

    for rule in plugin.rules() {
        let Some((_, name)) = rule
            .key()
            .filter(|&(owner, name)| owner == path && !name.is_empty() && !name.contains('/'))
        else {
            return Err(BuildError::Missing {
                element: format!("public {} rule ID owned by {path}", rule.phase()),
            });
        };

        if !rules.insert((rule.phase(), name)) {
            return Err(BuildError::DuplicateName {
                scope: format!("{path} / {}", rule.phase()),
                name: name.into(),
            });
        }

        if let SyntaxRule::Block(block) = rule
            && block.is_fallback()
            && fallback.replace(name).is_some()
        {
            return Err(BuildError::Duplicate {
                element: format!("block fallback in {path}"),
            });
        }
    }

    Ok(PluginContract {
        rules,
        fallback,
        text_provider: plugin.has_text_provider(),
        block_policy: plugin.has_block_policy(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use markdown_definitions::PluginDeclaration as Declaration;

    #[test]
    fn repeated_plugin_registration_reuses_the_same_id() {
        let mut catalog = CatalogBuilder::new();
        let plugin = SyntaxPlugin::new(&Declaration::new("text"));
        let id = catalog.plugin(&plugin);

        assert_eq!(catalog.plugin(&plugin), id);
        assert_eq!(catalog.build().unwrap().describe().plugins.len(), 1);
    }
}
