use super::{BuildError, GrammarBuilder, ParsePhase, SyntaxPlugin, SyntaxRule};
use crate::engine::rule::{Rule, RuleId, RulePhase};
use std::collections::BinaryHeap;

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

        self.index(&rule)?;
        self.index(&anchor)?;
        self.precedence.push((rule, anchor));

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
            self.rules
                .iter()
                .find(|(_, rule)| rule.phase() == P::PHASE && rule.key() == Some(id.key()))
                .map(|(_, rule)| rule.clone())
                .ok_or_else(|| BuildError::Missing {
                    element: format!("{}/{}/{}", id.plugin, P::PHASE, id.name),
                })
        };

        let pair = (selected(rule)?, selected(anchor)?);
        self.precedence.push(pair);
        Ok(self)
    }

    fn index(&self, rule: &SyntaxRule) -> Result<usize, BuildError> {
        self.rules
            .iter()
            .position(|(_, existing)| existing.same(rule))
            .ok_or_else(|| BuildError::Missing {
                element: rule.description(),
            })
    }

    /// Both exact orders and partial constraints must respect the same mandatory edges.
    fn block_precedence(
        rules: &[(SyntaxPlugin, SyntaxRule)],
    ) -> Result<impl Iterator<Item = (usize, usize)>, BuildError> {
        let blocks = rules.iter().enumerate().filter_map(|(index, (_, rule))| {
            if let SyntaxRule::Block(block) = rule {
                Some((index, block))
            } else {
                None
            }
        });

        let mut fallbacks = blocks
            .clone()
            .filter_map(|(index, block)| block.is_fallback().then_some(index));
        let fallback = fallbacks.next();

        if fallbacks.next().is_some() {
            return Err(BuildError::Duplicate {
                element: "block fallback".into(),
            });
        }

        Ok(blocks.filter_map(move |(index, _)| {
            let last = fallback?;
            (index != last).then_some((index, last))
        }))
    }

    pub(super) fn ordered_indices(&self) -> Result<Vec<usize>, BuildError> {
        let count = self.rules.len();
        let mut block_precedence = Self::block_precedence(&self.rules)?.peekable();

        if self.precedence.is_empty() && block_precedence.peek().is_none() {
            return Ok((0..count).collect());
        }

        // Work from the end so an extension ordered before a core rule moves
        // forward, leaving trailing fallbacks such as paragraph in place. All
        // edges stay within one phase. Ties follow the registration order.
        let mut predecessors = vec![Vec::new(); count];
        let mut successors = vec![0; count];

        for (from, to) in block_precedence {
            predecessors[to].push(from);
            successors[from] += 1;
        }

        for (rule, anchor) in &self.precedence {
            let from = self.index(rule)?;
            let to = self.index(anchor)?;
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
            return Err(BuildError::PrecedenceCycle {
                phase: self.rules[index].1.phase(),
            });
        }

        order.reverse();
        Ok(order)
    }

    /// Select an exact order satisfying all existing constraints atomically.
    pub fn reorder(&mut self, order: &[SyntaxRule]) -> Result<&mut Self, BuildError> {
        if order.len() != self.rules.len() {
            return Err(BuildError::Missing {
                element: "complete registered rule order".into(),
            });
        }

        let mut positions = vec![None; order.len()];
        let mut rules = Vec::with_capacity(order.len());

        for rule in order {
            let index = self.index(rule)?;
            if positions[index].replace(rules.len()).is_some() {
                return Err(BuildError::Duplicate {
                    element: rule.description(),
                });
            }

            rules.push(self.rules[index].clone());
        }

        if Self::block_precedence(&rules)?.any(|(from, to)| from > to) {
            return Err(BuildError::PrecedenceCycle {
                phase: ParsePhase::Block,
            });
        }

        for (rule, anchor) in &self.precedence {
            if positions[self.index(rule)?] >= positions[self.index(anchor)?] {
                return Err(BuildError::PrecedenceCycle {
                    phase: rule.phase(),
                });
            }
        }

        self.rules = rules;

        Ok(self)
    }
}
