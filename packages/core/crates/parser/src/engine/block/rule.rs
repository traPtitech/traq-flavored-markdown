use super::{BlockInput, BlockMatch, BlockProbe};
use crate::engine::{Budget, ParseError, Rule};
use std::sync::Arc;

type ParseRule =
    dyn Fn(&BlockInput<'_>, &mut Budget) -> Result<Option<BlockMatch>, ParseError> + Send + Sync;

type ProbeRule = dyn Fn(&BlockProbe<'_>) -> bool + Send + Sync;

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
        F: Fn(&BlockInput<'_>, &mut Budget) -> Result<Option<BlockMatch>, ParseError>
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

    /// Run after every ordinary block rule, including later extensions.
    #[must_use]
    pub fn fallback(mut self) -> Self {
        self.implementation_mut().fallback = true;
        self
    }

    pub(in crate::engine) fn is_fallback(&self) -> bool {
        self.implementation().fallback
    }

    #[must_use]
    pub fn interrupts<F>(mut self, probe: F) -> Self
    where
        F: Fn(&BlockProbe<'_>) -> bool + Send + Sync + 'static,
    {
        self.implementation_mut().interrupt = Some(Arc::new(probe));
        self
    }

    pub(super) fn parse(
        &self,
        input: &BlockInput<'_>,
        budget: &mut Budget,
    ) -> Result<Option<BlockMatch>, ParseError> {
        (self.implementation().parse)(input, budget)
    }

    pub(super) fn can_interrupt(&self, probe: &BlockProbe<'_>) -> bool {
        self.implementation()
            .interrupt
            .as_ref()
            .is_some_and(|interrupt| interrupt(probe))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn changing_the_probe_preserves_the_shared_rule_snapshot() {
        let original = BlockRule::new(|_, _| Ok(None));
        let modified = original.clone().interrupts(|_| true);
        let probe = BlockProbe {
            line: "x",
            next: None,
            context: &(),
        };

        assert!(!original.can_interrupt(&probe));
        assert!(modified.can_interrupt(&probe));
        assert!(!original.same(&modified));
    }
}
