use super::CatalogPluginIndex;
use markdown_parser::{
    BuildError, GrammarBuilder, SyntaxPlugin,
    grammar::{Block, Inline, RuleId, RuleKey, RulePhase, Text},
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
        PhaseOrder::new(&mut self.block)
    }

    pub fn inline(&mut self) -> PhaseOrder<'_, Inline> {
        PhaseOrder::new(&mut self.inline)
    }

    pub fn text(&mut self) -> PhaseOrder<'_, Text> {
        PhaseOrder::new(&mut self.text)
    }

    fn keys(&self) -> impl Iterator<Item = RuleKey> {
        self.block
            .iter()
            .copied()
            .map(RuleId::key)
            .chain(self.inline.iter().copied().map(RuleId::key))
            .chain(self.text.iter().copied().map(RuleId::key))
    }

    pub(super) fn resolve(
        self,
        available: &HashSet<RuleKey>,
        requirements: &[(CatalogPluginIndex, Vec<RuleKey>)],
    ) -> Result<ResolvedOrder, BuildError> {
        let order: Vec<_> = self.keys().collect();

        for key in &order {
            if !available.contains(key) {
                return Err(BuildError::Missing {
                    element: key.to_string(),
                });
            }
        }

        let positions: HashSet<_> = order.iter().copied().collect();
        let missing = requirements
            .iter()
            .filter_map(|(id, rules)| {
                let rule = rules.iter().find(|key| !positions.contains(*key))?;
                Some((*id, *rule))
            })
            .collect();

        Ok(ResolvedOrder { order, missing })
    }
}

/// Export validation has already checked every shared provider and variant.
pub(super) fn required_rules(root: &SyntaxPlugin) -> Vec<RuleKey> {
    let mut pending = vec![root];
    let mut visited: Vec<&SyntaxPlugin> = Vec::new();
    let mut keys = Vec::new();

    while let Some(plugin) = pending.pop() {
        if visited.iter().any(|previous| previous.same(plugin)) {
            continue;
        }

        visited.push(plugin);
        keys.extend(plugin.rules().iter().filter_map(SyntaxRule::key));
        pending.extend(plugin.requirements().iter().rev());
    }

    keys
}

pub(super) struct ResolvedOrder {
    order: Vec<RuleKey>,
    missing: HashMap<CatalogPluginIndex, RuleKey>,
}

impl ResolvedOrder {
    pub(super) fn check(
        &self,
        id: CatalogPluginIndex,
        plugin: &str,
        order: &str,
    ) -> Result<(), BuildError> {
        if let Some(key) = self.missing.get(&id) {
            return Err(BuildError::Missing {
                element: format!("{key} required by {plugin} in order {order}"),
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

        builder.apply_order(&self.order)?;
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
    rules: &'a mut Vec<RuleId<P>>,
}

impl<'a, P: RulePhase> PhaseOrder<'a, P> {
    fn new(rules: &'a mut Vec<RuleId<P>>) -> Self {
        Self { rules }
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
                let label = format!("{}/{}", rule.plugin, rule.name);
                return Err(BuildError::PrecedenceCycle {
                    phase: P::PHASE,
                    path: vec![label.clone(), label],
                });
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
                element: rule.key().to_string(),
            })
    }

    fn batch(
        &self,
        rules: impl IntoIterator<Item = RuleId<P>>,
    ) -> Result<Vec<RuleId<P>>, BuildError> {
        let mut seen = HashSet::new();
        let mut batch = Vec::new();

        for rule in rules {
            if !rule.key().is_valid() {
                return Err(BuildError::Missing {
                    element: format!("valid {} rule ID for {rule:?}", P::PHASE),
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
            element: rule.key().to_string(),
        }
    }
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
