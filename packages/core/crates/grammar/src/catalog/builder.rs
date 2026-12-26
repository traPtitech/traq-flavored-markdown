use super::{Catalog, CatalogDescription, GroupSpec, PluginSpec, PresetSpec, RuleSpec};
use crate::{CatalogExports, GroupId, PluginId, PresetId, RuleId, RuleOrder};
use markdown_parser::{
    BuildError, GrammarBuilder, ParsePhase, SyntaxPlugin, grammar::PluginGroup, rules::SyntaxRule,
};
use std::collections::{BTreeMap, HashMap, HashSet};

/// Collects implementations and profile orders before resolving their references.
#[derive(Default)]
pub struct CatalogBuilder {
    orders: BTreeMap<String, RuleOrder>,
    variants: HashMap<PluginId, BTreeMap<String, SyntaxPlugin>>,
    groups: Vec<(PluginGroup, GroupSpec)>,
    plugins: Vec<(SyntaxPlugin, PluginSpec)>,
    rules: Vec<SyntaxRule>,
    presets: Vec<PresetSpec>,
    exports: CatalogExports,
}

impl CatalogBuilder {
    pub fn new() -> Self {
        Self::default()
    }

    fn group(&mut self, group: &PluginGroup) -> GroupId {
        if let Some(index) = self.groups.iter().position(|(g, _)| g == group) {
            return GroupId(index);
        }

        let parent = group.parent().map(|parent| self.group(parent));
        let spec = GroupSpec {
            parent,
            name: group.name().to_owned(),
        };

        self.groups.push((group.clone(), spec));
        GroupId(self.groups.len() - 1)
    }

    pub fn plugin(&mut self, plugin: &SyntaxPlugin) -> PluginId {
        if let Some(index) = self.plugins.iter().position(|(p, _)| p.same(plugin)) {
            return PluginId(index);
        }

        let group = plugin.namespace().map(|group| self.group(group));
        let rules = plugin.rules().iter().map(|rule| self.rule(rule)).collect();

        let id = PluginId(self.plugins.len());
        let spec = PluginSpec {
            group,
            name: plugin.name().to_owned(),
            rules,
            text_provider: plugin.has_text_provider().then_some(id),
            block_policy: plugin.has_block_policy().then_some(id),
        };

        self.plugins.push((plugin.clone(), spec));
        id
    }

    pub fn export_plugin(
        &mut self,
        group: &str,
        member: &str,
        plugin: &SyntaxPlugin,
    ) -> Result<PluginId, BuildError> {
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

        Ok(id)
    }

    pub fn preset(&mut self, definition: &GrammarBuilder) -> Result<PresetId, BuildError> {
        // Metadata registration validates the recipe without compiling dispatch
        // tables or invoking a preset parser for recognizer warmup.
        let resolved = definition.resolve()?;
        let description = resolved.describe();
        let plugins = resolved.plugins().map(|p| self.plugin(p)).collect();
        let order = resolved.rules().map(|(_, rule)| self.rule(rule)).collect();

        self.presets.push(PresetSpec {
            plugins,
            order,
            description,
        });

        Ok(PresetId(self.presets.len() - 1))
    }

    fn rule(&mut self, rule: &SyntaxRule) -> RuleId {
        if let Some(index) = self
            .rules
            .iter()
            .position(|registered| registered.same(rule) && registered.key() == rule.key())
        {
            return RuleId(index);
        }

        let id = RuleId(self.rules.len());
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

    pub fn register_variant(
        &mut self,
        id: PluginId,
        name: &str,
        syntax: &SyntaxPlugin,
    ) -> Result<(), BuildError> {
        let Some((default, _)) = self.plugins.get(id.0) else {
            return Err(BuildError::Missing {
                element: name.into(),
            });
        };

        if !syntax.same_declaration(default) || name.is_empty() {
            return Err(BuildError::Missing {
                element: format!("variant {name} of {}", default.name()),
            });
        }

        let variants = self.variants.entry(id).or_default();

        if variants.contains_key(name) {
            return Err(BuildError::Duplicate {
                element: name.into(),
            });
        }

        variants.insert(name.into(), syntax.clone());
        Ok(())
    }

    /// Resolve orders after all plugins have been registered, in any order.
    pub fn build(mut self) -> Result<Catalog, BuildError> {
        let registered = self.validate_exports()?;

        for order in self.orders.values() {
            order.validate(&registered)?;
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
            presets: self.presets,
            exports: self.exports,
        };

        Ok(Catalog {
            description,
            plugins,
            variants: self.variants,
            orders: self.orders,
        })
    }

    fn validate_exports(&self) -> Result<GrammarBuilder, BuildError> {
        let mut registered = GrammarBuilder::new();

        for (group, members) in &self.exports.plugins {
            for (member, id) in members {
                let path = format!("{group}/{member}");
                let (default, _) = &self.plugins[id.0];
                let contract = plugin_contract(default, &path)?;
                registered.add(default)?;

                let Some(variants) = self.variants.get(id) else {
                    continue;
                };

                // All variants share one public rule order and provider description.
                for (name, variant) in variants {
                    if plugin_contract(variant, &path)? != contract
                        || !same_requirements(default, variant)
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

fn same_requirements(left: &SyntaxPlugin, right: &SyntaxPlugin) -> bool {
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
