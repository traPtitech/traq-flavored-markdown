use markdown_parser::{
    BuildError, GrammarBuilder, ParsePhase, SyntaxPlugin,
    grammar::{Block, Inline, RuleId, Text},
    rules::SyntaxRule,
};
use std::{
    collections::{BTreeMap, HashMap, HashSet},
    marker::PhantomData,
};

/// Each phase lists the complete precedence for a profile, including optional plugins.
#[derive(Debug, Default, Clone, PartialEq, Eq)]
pub struct RuleOrder {
    pub block: Vec<String>,
    pub inline: Vec<String>,
    pub text: Vec<String>,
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

    fn paths(&self) -> impl Iterator<Item = (ParsePhase, &str)> {
        [
            (ParsePhase::Block, &self.block),
            (ParsePhase::Inline, &self.inline),
            (ParsePhase::Text, &self.text),
        ]
        .into_iter()
        .flat_map(|(phase, paths)| paths.iter().map(move |path| (phase, path.as_str())))
    }

    pub(super) fn validate(&self, registered: &GrammarBuilder) -> Result<(), BuildError> {
        let available = indexed_rules(registered);
        let mut seen = HashSet::new();

        for (phase, path) in self.paths() {
            if !seen.insert((phase, path)) {
                return Err(BuildError::Duplicate {
                    element: path.into(),
                });
            }

            if !available.contains_key(&(phase, split(path)?)) {
                return Err(BuildError::Missing {
                    element: path.into(),
                });
            }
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
        let mut order = Vec::with_capacity(builder.rule_count());

        for (phase, path) in self.paths() {
            if let Some(&rule) = active.get(&(phase, split(path)?)) {
                order.push(rule.clone());
            }
        }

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
    paths: &'a mut Vec<String>,
    marker: PhantomData<fn() -> P>,
}

impl<'a, P> PhaseOrder<'a, P> {
    fn new(phase: ParsePhase, paths: &'a mut Vec<String>) -> Self {
        Self {
            phase,
            paths,
            marker: PhantomData,
        }
    }

    pub fn append(&mut self, rules: impl IntoIterator<Item = RuleId<P>>) -> Result<(), BuildError> {
        self.insert(self.paths.len(), rules)
    }

    pub fn before(
        &mut self,
        anchor: RuleId<P>,
        rules: impl IntoIterator<Item = RuleId<P>>,
    ) -> Result<(), BuildError> {
        let anchor = self.path(anchor)?;
        let index = self.position(&anchor)?;
        self.insert(index, rules)
    }

    /// Move existing rules together in the supplied order.
    pub fn move_before(
        &mut self,
        anchor: RuleId<P>,
        rules: impl IntoIterator<Item = RuleId<P>>,
    ) -> Result<(), BuildError> {
        let anchor = self.path(anchor)?;
        let index = self.position(&anchor)?;
        let paths = self.batch(rules)?;

        for path in &paths {
            if path == &anchor {
                return Err(BuildError::PrecedenceCycle { phase: self.phase });
            }

            self.position(path)?;
        }

        let moved: HashSet<_> = paths.iter().collect();
        let destination = self.paths[..index]
            .iter()
            .filter(|path| !moved.contains(*path))
            .count();

        self.paths.retain(|path| !moved.contains(path));
        self.paths.splice(destination..destination, paths);
        Ok(())
    }

    fn position(&self, path: &str) -> Result<usize, BuildError> {
        self.paths
            .iter()
            .position(|candidate| candidate == path)
            .ok_or_else(|| BuildError::Missing {
                element: format!("{} rule {path}", self.phase),
            })
    }

    fn path(&self, rule: RuleId<P>) -> Result<String, BuildError> {
        if rule.plugin.is_empty() || rule.name.is_empty() || rule.name.contains('/') {
            return Err(BuildError::Missing {
                element: format!("valid {} rule ID for {rule:?}", self.phase),
            });
        }

        Ok(format!("{}/{}", rule.plugin, rule.name))
    }

    fn batch(&self, rules: impl IntoIterator<Item = RuleId<P>>) -> Result<Vec<String>, BuildError> {
        let mut seen = HashSet::new();
        let mut paths = Vec::new();

        for rule in rules {
            let path = self.path(rule)?;

            if !seen.insert(rule) {
                return Err(self.duplicate(&path));
            }

            paths.push(path);
        }

        Ok(paths)
    }

    fn insert(
        &mut self,
        index: usize,
        rules: impl IntoIterator<Item = RuleId<P>>,
    ) -> Result<(), BuildError> {
        let paths = self.batch(rules)?;

        if let Some(duplicate) = paths.iter().find(|path| self.paths.contains(path)) {
            return Err(self.duplicate(duplicate));
        }

        self.paths.splice(index..index, paths);
        Ok(())
    }

    fn duplicate(&self, path: &str) -> BuildError {
        BuildError::Duplicate {
            element: format!("{} rule {path}", self.phase),
        }
    }
}

type RuleKey<'a> = (ParsePhase, (&'a str, &'a str));

fn indexed_rules(builder: &GrammarBuilder) -> HashMap<RuleKey<'_>, &SyntaxRule> {
    builder
        .plugins()
        .flat_map(SyntaxPlugin::rules)
        .filter_map(|rule| rule.key().map(|key| ((rule.phase(), key), rule)))
        .collect()
}

fn split(path: &str) -> Result<(&str, &str), BuildError> {
    path.rsplit_once('/').ok_or_else(|| BuildError::Missing {
        element: path.into(),
    })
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

        assert_eq!(
            order.block,
            [
                "custom/block/b",
                "custom/block/d",
                "custom/block/a",
                "custom/block/c"
            ]
        );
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
