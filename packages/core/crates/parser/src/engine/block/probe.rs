use super::{BlockInput, LineIndex};
use crate::engine::{Budget, ParseError, ParsePhase};
use std::any::Any;

/// A competing rule can inspect the candidate line and one confirmed successor.
pub struct BlockProbe<'a> {
    line: &'a str,
    next: Option<&'a str>,
    context: &'a dyn Any,
    budget: &'a mut Budget,
}

impl<'a> BlockProbe<'a> {
    pub fn context<T: 'static>(&self) -> Option<&T> {
        self.context.downcast_ref()
    }

    pub fn line(&self) -> &'a str {
        self.line
    }

    /// Charge the next line only when a rule requests it.
    pub fn next_line(&mut self) -> Result<Option<&'a str>, ParseError> {
        self.next.map(|raw| read_line(raw, self.budget)).transpose()
    }

    /// Account for work beyond the initial scan of each line.
    pub fn spend(&mut self, work: usize) -> Result<(), ParseError> {
        self.budget.spend(work)
    }
}

fn read_line<'a>(raw: &'a str, budget: &mut Budget) -> Result<&'a str, ParseError> {
    budget.spend(raw.len())?;
    Ok(raw.trim_end_matches('\n'))
}

impl BlockInput<'_> {
    /// Read a line under the work limit, even if the candidate is later rejected.
    pub fn lookahead(&self, index: LineIndex, budget: &mut Budget) -> Result<&str, ParseError> {
        let range = self.lines.get(index).ok_or(ParseError::InternalError)?;
        read_line(&self.source[range.clone()], budget)
    }

    /// A continuation without a confirmed prefix belongs to the open leaf.
    pub fn interrupts<T: 'static>(
        &self,
        index: LineIndex,
        context: T,
        budget: &mut Budget,
    ) -> Result<bool, ParseError> {
        if self.is_continuation(index) {
            return Ok(false);
        }

        let line = self.lookahead(index, budget)?;
        let next = index + 1;
        let next = self
            .lines
            .get(next)
            .filter(|_| !self.is_continuation(next))
            .map(|range| &self.source[range.clone()]);

        let mut probe = BlockProbe {
            line,
            next,
            context: &context,
            budget,
        };

        for rule in self.rules.block_rules() {
            let Some(interrupt) = rule.probe() else {
                continue;
            };

            probe.spend(1)?;

            match interrupt(&mut probe) {
                Ok(true) => return Ok(true),
                Ok(false) => {}
                Err(error) => {
                    let position = self.source.source_offset(self.lines[index].start)?;
                    return Err(error.at_rule(ParsePhase::Block, rule.name(), position.get()));
                }
            }
        }

        Ok(false)
    }
}
