use super::{BlockInput, BlockProbe, BlockStart};
use crate::engine::{Budget, ParseError, Rule};
use std::sync::Arc;

type ParseRule =
    dyn Fn(&BlockInput<'_>, &mut Budget) -> Result<Option<BlockStart>, ParseError> + Send + Sync;

pub(super) type ProbeRule = dyn Fn(&mut BlockProbe<'_>) -> Result<bool, ParseError> + Send + Sync;

#[derive(Clone)]
pub struct BlockDefinition {
    parse: Arc<ParseRule>,
    interrupt: Option<Arc<ProbeRule>>,
    fallback: bool,
}

pub type BlockRule = Rule<BlockDefinition>;

impl BlockRule {
    pub fn new<F>(parse: F) -> Self
    where
        F: Fn(&BlockInput<'_>, &mut Budget) -> Result<Option<BlockStart>, ParseError>
            + Send
            + Sync
            + 'static,
    {
        Self::from(BlockDefinition {
            parse: Arc::new(parse),
            interrupt: None,
            fallback: false,
        })
    }

    /// Handle every line left unmatched by ordinary rules, including later extensions.
    ///
    /// ```compile_fail
    /// use markdown_parser::rules::block::BlockRule;
    /// let rule = BlockRule::fallback(|_, _| Ok(None));
    /// ```
    pub fn fallback<F>(parse: F) -> Self
    where
        F: Fn(&BlockInput<'_>, &mut Budget) -> Result<BlockStart, ParseError>
            + Send
            + Sync
            + 'static,
    {
        Self::from(BlockDefinition {
            parse: Arc::new(move |input, budget| parse(input, budget).map(Some)),
            interrupt: None,
            fallback: true,
        })
    }

    pub fn is_fallback(&self) -> bool {
        self.implementation().fallback
    }

    /// Register a predicate that only needs the candidate line.
    #[must_use]
    pub fn interrupts_line<F>(self, predicate: F) -> Self
    where
        F: Fn(&str) -> bool + Send + Sync + 'static,
    {
        self.interrupts(move |probe| Ok(predicate(probe.line())))
    }

    /// Inspect the caller's context or look ahead to the next confirmed line.
    #[must_use]
    pub fn interrupts<F>(mut self, probe: F) -> Self
    where
        F: Fn(&mut BlockProbe<'_>) -> Result<bool, ParseError> + Send + Sync + 'static,
    {
        self.implementation_mut().interrupt = Some(Arc::new(probe));
        self
    }

    pub(super) fn parse(
        &self,
        input: &BlockInput<'_>,
        budget: &mut Budget,
    ) -> Result<Option<BlockStart>, ParseError> {
        (self.implementation().parse)(input, budget)
    }

    pub(super) fn probe(&self) -> Option<&ProbeRule> {
        self.implementation().interrupt.as_deref()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn changing_the_probe_preserves_the_shared_rule_snapshot() {
        let original = BlockRule::new(|_, _| Ok(None));
        let modified = original.clone().interrupts_line(|_| true);

        assert!(original.probe().is_none());
        assert!(modified.probe().is_some());
        assert!(!original.same(&modified));
    }
}
