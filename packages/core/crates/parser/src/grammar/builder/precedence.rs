use super::{BuildError, GrammarBuilder, ParsePhase, SyntaxRule};
use crate::grammar::RuleKey;
use crate::grammar::rule::{Rule, RuleId, RulePhase};
use std::collections::{BinaryHeap, HashMap};

impl GrammarBuilder {
    /// Require one rule to precede another in the same phase. Constraints are
    /// resolved together when building the grammar. Cycles are configuration errors.
    /// ```compile_fail,E0308
    /// use markdown_parser::{GrammarBuilder, rules::{inline::InlineRule, block::BlockRule}};
    /// let mut builder = GrammarBuilder::new();
    /// let inline = InlineRule::new(b"x", |_, _| Ok(None));
    /// let block = BlockRule::new(|_, _| Ok(None));
    /// builder.before(&inline, &block);
    /// ```
    pub fn before<T: Clone>(
        &mut self,
        rule: &Rule<T>,
        anchor: &Rule<T>,
    ) -> Result<&mut Self, BuildError>
    where
        for<'a> SyntaxRule: From<&'a Rule<T>>,
    {
        let (rule, anchor) = (SyntaxRule::from(rule), SyntaxRule::from(anchor));

        self.precedence
            .push((self.index(&rule)?, self.index(&anchor)?));

        Ok(self)
    }

    /// Resolve public addresses against the current registration snapshots.
    ///
    /// ```compile_fail
    /// use markdown_parser::{GrammarBuilder, grammar::{Block, Inline, RuleId}};
    /// let block = RuleId::<Block>::new("app", "example");
    /// let inline = RuleId::<Inline>::new("app", "example");
    /// GrammarBuilder::new().before_id(block, inline);
    /// ```
    pub fn before_id<P: RulePhase>(
        &mut self,
        rule: RuleId<P>,
        anchor: RuleId<P>,
    ) -> Result<&mut Self, BuildError> {
        let selected = |id: RuleId<P>| {
            self.registered_rules()
                .position(|rule| rule.key() == Some(id.key()))
                .ok_or_else(|| BuildError::Missing {
                    element: id.key().to_string(),
                })
        };

        let pair = (selected(rule)?, selected(anchor)?);
        self.precedence.push(pair);
        Ok(self)
    }

    fn index(&self, rule: &SyntaxRule) -> Result<usize, BuildError> {
        self.registered_rules()
            .position(|existing| existing.same(rule))
            .ok_or_else(|| BuildError::Missing {
                element: rule.description(),
            })
    }

    pub(super) fn fallback(&self) -> Result<Option<usize>, BuildError> {
        let mut fallbacks = self
            .registered_rules()
            .enumerate()
            .filter_map(|(index, rule)| {
                matches!(rule, SyntaxRule::Block(block) if block.is_fallback()).then_some(index)
            });
        let fallback = fallbacks.next();

        if fallbacks.next().is_some() {
            return Err(BuildError::Duplicate {
                element: "block fallback".into(),
            });
        }

        Ok(fallback)
    }

    fn edges(&self, fallback: Option<usize>) -> impl Iterator<Item = (usize, usize)> {
        let mandatory = self
            .registered_rules()
            .enumerate()
            .filter_map(move |(index, rule)| {
                let last = fallback?;
                (index != last && rule.phase() == ParsePhase::Block).then_some((index, last))
            });

        mandatory.chain(self.precedence.iter().copied())
    }

    pub(super) fn ordered_indices(&self) -> Result<Vec<usize>, BuildError> {
        self.resolve_order(self.fallback()?)
    }

    pub(super) fn resolve_order(&self, fallback: Option<usize>) -> Result<Vec<usize>, BuildError> {
        let count = self.rules.len();
        if self.edges(fallback).all(|(from, to)| from < to) {
            return Ok((0..count).collect());
        }

        // Work from the end so an extension ordered before a core rule moves
        // forward, leaving trailing fallbacks such as paragraph in place. All
        // edges stay within one phase. Ties follow the registration order.
        let mut predecessors = vec![Vec::new(); count];
        let mut successors = vec![0; count];

        for (from, to) in self.edges(fallback) {
            predecessors[to].push(from);
            successors[from] += 1;
        }

        let mut ready: BinaryHeap<_> = (0..count).filter(|&i| successors[i] == 0).collect();
        let mut order = Vec::with_capacity(count);

        while let Some(index) = ready.pop() {
            order.push(index);

            for &previous in &predecessors[index] {
                successors[previous] -= 1;
                if successors[previous] == 0 {
                    ready.push(previous);
                }
            }
        }

        if let Some(index) = successors.iter().position(|&n| n != 0) {
            // Every remaining vertex leads to a cycle, but may be outside it.
            let mut next = vec![None; count];

            for (from, to) in self.edges(fallback) {
                if successors[to] > 0 {
                    next[from] = Some(to);
                }
            }

            let mut visited = vec![None; count];
            let mut path = Vec::new();
            let mut current = index;

            while visited[current].is_none() {
                visited[current] = Some(path.len());
                path.push(current);
                current = next[current].expect("remaining rule has a successor");
            }

            path.push(current);
            return Err(self.cycle(&path[visited[current].unwrap()..]));
        }

        order.reverse();
        Ok(order)
    }

    fn cycle(&self, indices: &[usize]) -> BuildError {
        let path = indices
            .iter()
            .map(|&index| {
                let (plugin, rule) = self.entry(index);

                if let Some(key) = rule.key() {
                    return format!("{}/{}", key.plugin, key.name);
                }

                let label = rule
                    .name()
                    .map(str::to_owned)
                    .unwrap_or_else(|| format!("#{}", self.rules[index].local + 1));
                format!("{}/{label}", plugin.description())
            })
            .collect();

        BuildError::PrecedenceCycle {
            phase: self.rule(indices[0]).phase(),
            path,
        }
    }

    /// Select an exact order satisfying all existing constraints atomically.
    pub fn reorder(&mut self, order: &[SyntaxRule]) -> Result<&mut Self, BuildError> {
        let indices = order
            .iter()
            .map(|rule| self.index(rule))
            .collect::<Result<Vec<_>, _>>()?;
        self.reorder_indices(indices)
    }

    /// Apply a profile's order to its active rules. Every registered rule must occur once.
    pub fn apply_order(&mut self, order: &[RuleKey]) -> Result<&mut Self, BuildError> {
        let active: HashMap<_, _> = self
            .registered_rules()
            .enumerate()
            .filter_map(|(index, rule)| rule.key().map(|key| (key, index)))
            .collect();

        let indices = order
            .iter()
            .filter_map(|key| active.get(key).copied())
            .collect();
        self.reorder_indices(indices)
    }

    fn reorder_indices(&mut self, indices: Vec<usize>) -> Result<&mut Self, BuildError> {
        if indices.len() != self.rules.len() {
            return Err(BuildError::Missing {
                element: "complete registered rule order".into(),
            });
        }

        let mut positions = vec![None; indices.len()];

        for (position, &index) in indices.iter().enumerate() {
            if positions[index].replace(position).is_some() {
                return Err(BuildError::Duplicate {
                    element: self.rule(index).description(),
                });
            }
        }

        for (from, to) in self.edges(self.fallback()?) {
            if positions[from] >= positions[to] {
                // The requested order adds the reverse of the required edge.
                return Err(self.cycle(&[from, to, from]));
            }
        }

        self.rules = indices.into_iter().map(|index| self.rules[index]).collect();
        self.remap_precedence(&positions);
        Ok(self)
    }

    pub(super) fn remap_precedence(&mut self, positions: &[Option<usize>]) {
        self.precedence.retain_mut(|(from, to)| {
            let (Some(start), Some(end)) = (positions[*from], positions[*to]) else {
                return false;
            };

            *from = start;
            *to = end;
            true
        });
    }
}
