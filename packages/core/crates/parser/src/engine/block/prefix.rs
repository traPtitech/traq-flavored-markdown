use super::scan::{block_lines, scan_from};
use super::{BlockInput, BlockMatch, DraftNode, LineIndex, Lines};
use crate::rules::Budget;
use crate::source::{SourceView, ViewRange};
use crate::{AnyPayload, ParseError};
use std::cell::Cell;

/// How a line participates in a container with a repeated prefix.
pub enum LinePrefix {
    Strip(usize),
    Continuation,
    End,
}

type Classify = fn(&BlockInput<'_>, LineIndex) -> LinePrefix;

pub(super) type PrefixCache = Cell<Option<Box<Projection>>>;

/// A rejected continuation may be followed by another container with the
/// same prefixes. Retain its source mapping, never its rule decisions.
pub(super) struct Projection {
    classify: Classify,
    first: LineIndex,
    ranges: Vec<ViewRange>,
    source: SourceView,
    lines: Vec<ViewRange>,
    continuations: Vec<LineIndex>,
    nested: PrefixCache,
}

impl Projection {
    fn new(
        input: &BlockInput<'_>,
        classify: Classify,
        budget: &mut Budget,
    ) -> Result<Self, ParseError> {
        let mut ranges = Vec::new();
        let mut continuations = Vec::new();

        for index in input.lines.indices(input.start..input.lines.end()) {
            let line = input.lines[index].clone();
            let prefix = if input.is_continuation(index) {
                LinePrefix::Continuation
            } else {
                classify(input, index)
            };

            match prefix {
                LinePrefix::Strip(width) => {
                    if width > input.line(index).len() {
                        return Err(ParseError::InternalError);
                    }

                    ranges.push(line.start + width..line.end);
                }
                LinePrefix::Continuation => {
                    continuations.push(LineIndex::new(ranges.len()));
                    ranges.push(line);
                }
                LinePrefix::End => break,
            }
        }

        let source = input.source.join(&ranges)?;
        let lines = block_lines(&source, budget, input.depth + 1)?;

        Ok(Self {
            classify,
            first: input.start,
            ranges,
            source,
            lines,
            continuations,
            nested: PrefixCache::default(),
        })
    }

    fn contains(&self, index: LineIndex, classify: Classify) -> bool {
        std::ptr::fn_addr_eq(self.classify, classify)
            && index >= self.first
            && index < self.first + self.ranges.len()
    }
}

impl BlockInput<'_> {
    /// The prefix classifier must depend only on the given line and its
    /// lookahead. Sibling containers can then share the projected lines.
    pub fn prefixed(
        &self,
        payload: AnyPayload,
        classify: Classify,
        budget: &mut Budget,
    ) -> Result<BlockMatch, ParseError> {
        if !self.container {
            return Err(ParseError::InternalError);
        }

        budget.nesting(self.depth + 1)?;

        let projection = match self.prefixes.take() {
            Some(previous) if previous.contains(self.start, classify) => previous,
            _ => Box::new(Projection::new(self, classify, budget)?),
        };

        let offset = self.start - projection.first;
        let child = BlockInput {
            source: &projection.source,
            lines: Lines::new(&projection.lines),
            start: LineIndex::new(offset),
            first: LineIndex::new(offset),
            grammar: self.grammar,
            depth: self.depth + 1,
            continuations: &projection.continuations,
            container: false,
            prefixes: &projection.nested,
        };
        let children = scan_from(child, budget)?;
        let stop = offset + children.consumed_lines();
        let stop = if stop >= projection.lines.len() {
            projection.ranges.len()
        } else {
            stop
        };

        if stop <= offset {
            return Err(ParseError::InternalError);
        }

        let end = self.start + (stop - offset);
        let ranges = &projection.ranges[offset..stop];
        let syntax = self.source.prefix_syntax(
            ranges,
            ranges
                .iter()
                .enumerate()
                .map(|(index, range)| self.lines[self.start + index].start..range.start),
            budget,
        )?;

        if stop < projection.ranges.len() {
            self.prefixes.set(Some(projection));
        }

        let node = DraftNode::new(self.span_until(end)?, payload, children.into_content())
            .with_syntax(syntax);
        Ok(BlockMatch::node(end, node))
    }
}
