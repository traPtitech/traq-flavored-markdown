use super::CatalogPluginIndex;
use markdown_parser::{
    BuildError, GrammarBuilder, ParsePhase, SyntaxPlugin,
    grammar::{Block, Inline, RuleId, Text},
    rules::SyntaxRule,
};
use std::collections::{BTreeMap, HashMap, HashSet};

/// Each phase lists the complete precedence for a profile, including optional plugins.
#[derive(Debug, Default, Clone, PartialEq, Eq)]
pub struct RuleOrder {
    block: Vec<RuleId<Block>>,
    inline: Vec<RuleId<Inline>>,
    text: Vec<RuleId<Text>>,
}

impl RuleOrder {
    pub fn block(&mut self) -> PhaseOrder<'_, Block> {
        PhaseOrder::new(ParsePhase::Block, &mut self.block)
    }

    pub fn inline(&mut self) -> PhaseOrder<'_, Inline> {
        PhaseOrder::new(ParsePhase::Inline, &mut self.inline)
    }

    pub fn text(&mut self) -> PhaseOrder<'_, Text> {
        PhaseOrder::new(ParsePhase::Text, &mut self.text)
    }

    fn keys(&self) -> impl Iterator<Item = RuleKey> {
        fn phase_keys<P>(phase: ParsePhase, rules: &[RuleId<P>]) -> impl Iterator<Item = RuleKey> {
            rules.iter().map(move |id| (phase, (id.plugin, id.name)))
        }

        phase_keys(ParsePhase::Block, &self.block)
            .chain(phase_keys(ParsePhase::Inline, &self.inline))
            .chain(phase_keys(ParsePhase::Text, &self.text))
    }

    pub(super) fn resolve(
        self,
        registered: &GrammarBuilder,
        requirements: &[Vec<RuleKey>],
    ) -> Result<ResolvedOrder, BuildError> {
        let available = indexed_rules(registered);

        for key @ (phase, (plugin, name)) in self.keys() {
            if !available.contains_key(&key) {
                return Err(BuildError::Missing {
                    element: format!("{phase} rule {plugin}/{name}"),
                });
            }
        }

        let positions: HashSet<_> = self.keys().collect();
        let missing = requirements
            .iter()
            .enumerate()
            .filter_map(|(index, rules)| {
                let rule = rules.iter().find(|key| !positions.contains(*key))?;
                Some((CatalogPluginIndex(index), *rule))
            })
            .collect();

        Ok(ResolvedOrder {
            order: self,
            missing,
        })
    }
}

/// Each export and its variants share the default implementation's providers.
pub(super) fn required_rules<'a>(
    plugins: impl Iterator<Item = &'a SyntaxPlugin>,
) -> Result<Vec<Vec<RuleKey>>, BuildError> {
    plugins
        .map(|plugin| {
            let mut builder = GrammarBuilder::new();
            builder.add(plugin)?;

            Ok(builder
                .plugins()
                .flat_map(SyntaxPlugin::rules)
                .filter_map(rule_key)
                .collect())
        })
        .collect()
}

pub(super) struct ResolvedOrder {
    order: RuleOrder,
    missing: HashMap<CatalogPluginIndex, RuleKey>,
}

impl ResolvedOrder {
    pub(super) fn check(
        &self,
        id: CatalogPluginIndex,
        plugin: &str,
        order: &str,
    ) -> Result<(), BuildError> {
        if let Some((phase, (owner, name))) = self.missing.get(&id) {
            return Err(BuildError::Missing {
                element: format!(
                    "{phase} rule {owner}/{name} required by {plugin} in order {order}"
                ),
            });
        }

        Ok(())
    }

    pub(super) fn builder(
        &self,
        selected: &BTreeMap<&str, &SyntaxPlugin>,
    ) -> Result<GrammarBuilder, BuildError> {
        let mut builder = GrammarBuilder::new();

        for plugin in selected.values() {
            builder.add(plugin)?;
        }

        let active = indexed_rules(&builder);
        let order: Vec<_> = self
            .order
            .keys()
            .filter_map(|key| active.get(&key).copied())
            .cloned()
            .collect();

        builder.reorder(&order)?;
        Ok(builder)
    }
}

/// Edits one phase at a time. Rejected edits leave the order unchanged.
///
/// ```compile_fail
/// use markdown_grammar::RuleOrder;
/// use markdown_parser::grammar::{Block, RuleId};
/// let fence = RuleId::<Block>::new("commonmark/fence", "fence");
/// RuleOrder::default().inline().append([fence]).unwrap();
/// ```
pub struct PhaseOrder<'a, P> {
    phase: ParsePhase,
    rules: &'a mut Vec<RuleId<P>>,
}

impl<'a, P> PhaseOrder<'a, P> {
    fn new(phase: ParsePhase, rules: &'a mut Vec<RuleId<P>>) -> Self {
        Self { phase, rules }
    }

    pub fn append(&mut self, rules: impl IntoIterator<Item = RuleId<P>>) -> Result<(), BuildError> {
        self.insert(self.rules.len(), rules)
    }

    pub fn before(
        &mut self,
        anchor: RuleId<P>,
        rules: impl IntoIterator<Item = RuleId<P>>,
    ) -> Result<(), BuildError> {
        let index = self.position(anchor)?;
        self.insert(index, rules)
    }

    /// Move existing rules together in the supplied order.
    pub fn move_before(
        &mut self,
        anchor: RuleId<P>,
        rules: impl IntoIterator<Item = RuleId<P>>,
    ) -> Result<(), BuildError> {
        let index = self.position(anchor)?;
        let rules = self.batch(rules)?;

        for &rule in &rules {
            if rule == anchor {
                return Err(BuildError::PrecedenceCycle { phase: self.phase });
            }

            self.position(rule)?;
        }

        let moved: HashSet<_> = rules.iter().copied().collect();
        let destination = self.rules[..index]
            .iter()
            .filter(|rule| !moved.contains(rule))
            .count();

        self.rules.retain(|rule| !moved.contains(rule));
        self.rules.splice(destination..destination, rules);
        Ok(())
    }

    fn position(&self, rule: RuleId<P>) -> Result<usize, BuildError> {
        self.rules
            .iter()
            .position(|candidate| *candidate == rule)
            .ok_or_else(|| BuildError::Missing {
                element: format!("{} rule {}/{}", self.phase, rule.plugin, rule.name),
            })
    }

    fn batch(
        &self,
        rules: impl IntoIterator<Item = RuleId<P>>,
    ) -> Result<Vec<RuleId<P>>, BuildError> {
        let mut seen = HashSet::new();
        let mut batch = Vec::new();

        for rule in rules {
            if rule.plugin.is_empty() || rule.name.is_empty() || rule.name.contains('/') {
                return Err(BuildError::Missing {
                    element: format!("valid {} rule ID for {rule:?}", self.phase),
                });
            }

            if !seen.insert(rule) {
                return Err(self.duplicate(rule));
            }

            batch.push(rule);
        }

        Ok(batch)
    }

    fn insert(
        &mut self,
        index: usize,
        rules: impl IntoIterator<Item = RuleId<P>>,
    ) -> Result<(), BuildError> {
        let rules = self.batch(rules)?;

        if let Some(&duplicate) = rules.iter().find(|rule| self.rules.contains(rule)) {
            return Err(self.duplicate(duplicate));
        }

        self.rules.splice(index..index, rules);
        Ok(())
    }

    fn duplicate(&self, rule: RuleId<P>) -> BuildError {
        BuildError::Duplicate {
            element: format!("{} rule {}/{}", self.phase, rule.plugin, rule.name),
        }
    }
}

pub(super) type RuleKey = (ParsePhase, (&'static str, &'static str));

fn rule_key(rule: &SyntaxRule) -> Option<RuleKey> {
    rule.key().map(|key| (rule.phase(), key))
}

fn indexed_rules(builder: &GrammarBuilder) -> HashMap<RuleKey, &SyntaxRule> {
    builder
        .plugins()
        .flat_map(SyntaxPlugin::rules)
        .filter_map(|rule| rule_key(rule).map(|key| (key, rule)))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn moves_rules_from_both_sides_of_an_anchor_in_the_requested_order() {
        let mut order = RuleOrder::default();
        let [a, b, c, d] = ["a", "b", "c", "d"].map(|name| RuleId::new("custom/block", name));

        order.block().append([a, b, c, d]).unwrap();
        order.block().move_before(c, [d, a]).unwrap();

        assert_eq!(order.block, [b, d, a, c]);
    }

    #[test]
    fn an_invalid_rule_name_cannot_alias_an_existing_path() {
        let mut order = RuleOrder::default();
        order
            .block()
            .append([RuleId::new("custom/block", "a")])
            .unwrap();
        let original = order.clone();

        let result = order.block().before(
            RuleId::new("custom", "block/a"),
            [RuleId::new("custom/block", "b")],
        );

        assert!(matches!(result, Err(BuildError::Missing { .. })));
        assert_eq!(order, original);
    }
}
