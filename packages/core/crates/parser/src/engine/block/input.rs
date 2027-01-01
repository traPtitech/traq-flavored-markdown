use super::{BlockDefinition, BlockInput, CompletedBlock, DraftNode, LineIndex};
use crate::{AnyPayload, ParseError, Span, engine::source::SourceView};
use std::ops::Range;

impl BlockInput<'_> {
    /// Query a cooperating rule by its public ID, including after plugin composition.
    pub fn has_rule(&self, id: crate::grammar::RuleId<BlockDefinition>) -> bool {
        self.rules.has_block_rule(id)
    }

    /// The source mapping may be shared by sibling containers.
    pub fn is_first_line(&self) -> bool {
        self.start == self.first
    }

    /// Such a line may continue an open leaf, but cannot start another child.
    pub fn is_continuation(&self, line: LineIndex) -> bool {
        self.continuations.binary_search(&line).is_ok()
    }

    pub fn line(&self, index: LineIndex) -> &str {
        self.source[self.lines[index].clone()].trim_end_matches('\n')
    }

    pub fn current(&self) -> &str {
        self.line(self.start)
    }

    /// Map a consumed line interval to the original UTF-8 source, including its newline.
    pub fn span_until(&self, end: LineIndex) -> Result<Span, ParseError> {
        if self.start >= end || end > self.lines.end() {
            return Err(ParseError::InternalError);
        }

        self.source
            .source_span(self.lines[self.start].start..self.lines[end - 1].end)
    }

    /// Select body lines, including an empty body at any valid line boundary.
    pub fn body(&self, lines: Range<LineIndex>) -> Result<SourceView, ParseError> {
        if lines.start > lines.end || lines.end > self.lines.end() {
            return Err(ParseError::InternalError);
        }

        if lines.is_empty() {
            let position = self
                .lines
                .get(lines.start)
                .map_or(self.source.offset(self.source.text().len())?, |r| r.start);

            self.source.join(&[position..position])
        } else {
            self.source.join(&self.lines[lines])
        }
    }

    pub fn leaf(&self, end: LineIndex, payload: AnyPayload) -> Result<CompletedBlock, ParseError> {
        Ok(CompletedBlock::node(
            end,
            DraftNode::leaf(self.span_until(end)?, payload),
        ))
    }

    pub fn blocks(
        &self,
        end: LineIndex,
        payload: AnyPayload,
        body: Range<LineIndex>,
    ) -> Result<CompletedBlock, ParseError> {
        // Definitions may update parser state without producing a node whose span we can check.
        if body.start < self.start || body.end > end {
            return Err(ParseError::InternalError);
        }

        Ok(CompletedBlock::node(
            end,
            DraftNode::blocks(self.span_until(end)?, payload, self.body(body)?),
        ))
    }
}
