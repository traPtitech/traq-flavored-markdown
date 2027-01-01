use super::{Catalog, CatalogDescription, GroupSpec, PluginSpec, RegisteredPlugin, RuleSpec};
use crate::{CatalogGroupIndex, CatalogPluginIndex, CatalogRuleIndex, RuleOrder};
use markdown_parser::{
    BuildError, GrammarBuilder, ParsePhase, SyntaxPlugin, grammar::PluginGroup, rules::SyntaxRule,
};
use std::collections::{BTreeMap, HashSet};

/// Collects implementations and profile orders before resolving their references.
#[derive(Default)]
pub struct CatalogBuilder {
    orders: BTreeMap<String, RuleOrder>,
    exports: BTreeMap<(String, String), RegisteredPlugin>,
}

impl CatalogBuilder {
    pub fn new() -> Self {
        Self::default()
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

        let std::collections::btree_map::Entry::Vacant(slot) =
            self.exports.entry((group.into(), member.into()))
        else {
            return Err(BuildError::Duplicate {
                element: format!("plugin export {group}/{member}"),
            });
        };

        let entry = slot.insert(RegisteredPlugin {
            default: plugin.clone(),
            variants: BTreeMap::new(),
        });

        Ok(PluginRegistration {
            default: &entry.default,
            variants: &mut entry.variants,
        })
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
    pub fn build(self) -> Result<Catalog, BuildError> {
        let registered = self.validate_exports()?;
        let available = registered
            .plugins()
            .flat_map(SyntaxPlugin::rules)
            .filter_map(SyntaxRule::key)
            .collect();
        let mut requirements = Vec::with_capacity(self.exports.len());

        // Catalog-local indices enter the wire contract. Allocate them in export order.
        let mut layout = CatalogLayout::default();

        for ((group, member), entry) in self.exports {
            let rules = crate::order::required_rules(&entry.default);
            let id = layout.push(entry);
            requirements.push((id, rules));

            layout
                .description
                .exports
                .plugins
                .entry(group)
                .or_default()
                .insert(member, id);
        }

        let mut orders = BTreeMap::new();

        for (name, order) in self.orders {
            orders.insert(name, order.resolve(&available, &requirements)?);
        }

        for provider in registered
            .plugins()
            .filter(|plugin| registered.registration(plugin).is_none())
        {
            layout.push(RegisteredPlugin {
                default: provider.clone(),
                variants: BTreeMap::new(),
            });
        }

        Ok(Catalog {
            description: layout.description,
            plugins: layout.plugins,
            orders,
        })
    }

    fn validate_exports(&self) -> Result<GrammarBuilder, BuildError> {
        let mut registered = GrammarBuilder::new();

        for ((group, member), RegisteredPlugin { default, variants }) in &self.exports {
            let path = format!("{group}/{member}");
            let contract = plugin_contract(default, &path)?;
            registered.add(default)?;

            // All variants share one public rule order and provider description.
            for (name, variant) in variants {
                if plugin_contract(variant, &path)? != contract
                    || !has_same_providers(default, variant)
                {
                    return Err(BuildError::Missing {
                        element: format!("matching rules and providers for {path} variant {name}"),
                    });
                }
            }
        }

        // Shared providers participate in rule orders without becoming selectable exports.
        for provider in registered
            .plugins()
            .filter(|plugin| registered.registration(plugin).is_none())
        {
            if let Some(first) = provider.rules().first() {
                let key = first.key().ok_or_else(|| BuildError::Missing {
                    element: format!("public rule ID for provider {}", provider.name()),
                })?;

                plugin_contract(provider, key.plugin)?;
            }
        }

        Ok(registered)
    }
}

#[derive(Default)]
struct CatalogLayout {
    description: CatalogDescription,
    plugins: Vec<RegisteredPlugin>,
    groups: Vec<PluginGroup>,
}

impl CatalogLayout {
    fn group(&mut self, group: &PluginGroup) -> CatalogGroupIndex {
        if let Some(index) = self.groups.iter().position(|g| g == group) {
            return CatalogGroupIndex(index);
        }

        let parent = group.parent().map(|parent| self.group(parent));
        let spec = GroupSpec {
            parent,
            name: group.name().to_owned(),
        };

        self.description.groups.push(spec);
        self.groups.push(group.clone());
        CatalogGroupIndex(self.groups.len() - 1)
    }

    fn push(&mut self, entry: RegisteredPlugin) -> CatalogPluginIndex {
        let plugin = &entry.default;
        let group = plugin.namespace().map(|group| self.group(group));
        let rules = plugin
            .rules()
            .iter()
            .map(|rule| {
                let index = CatalogRuleIndex(self.description.rules.len());

                self.description.rules.push(RuleSpec {
                    name: rule.key().map(|key| key.name.to_owned()),
                    phase: rule.phase(),
                });

                index
            })
            .collect();

        let id = CatalogPluginIndex(self.plugins.len());

        self.description.plugins.push(PluginSpec {
            group,
            name: plugin.name().to_owned(),
            rules,
            text_provider: plugin.has_text_provider().then_some(id),
            block_policy: plugin.has_block_policy().then_some(id),
        });
        self.plugins.push(entry);
        id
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
        let Some(key) = rule
            .key()
            .filter(|key| key.plugin == path && key.is_valid())
        else {
            return Err(BuildError::Missing {
                element: format!("public {} rule ID owned by {path}", rule.phase()),
            });
        };

        let name = key.name;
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
