use markdown_parser::rules::Budget;
use markdown_parser::rules::block::{ContainerInput, DraftNode, LineIndex};
use markdown_parser::source::ViewRange;
use markdown_parser::{AnyPayload, ParseError};

#[derive(Default)]
pub(super) struct ContainerBody {
    pub ranges: Vec<ViewRange>,
    continuations: Vec<LineIndex>,
}

impl ContainerBody {
    pub fn push_continuation(&mut self, range: ViewRange) {
        self.continuations.push(LineIndex::new(self.ranges.len()));
        self.ranges.push(range);
    }

    pub fn finish(
        mut self,
        input: &ContainerInput<'_>,
        start: LineIndex,
        mut end: LineIndex,
        payload: AnyPayload,
        budget: &mut Budget,
    ) -> Result<(LineIndex, DraftNode), ParseError> {
        let children = input.children(&self.ranges, &self.continuations, budget)?;

        // A list item can consume trailing blank lines outside its body. Only
        // a rejected continuation shortens the parent's original interval.
        let consumed_lines = children.consumed_lines();

        if consumed_lines < self.ranges.len() {
            self.ranges.truncate(consumed_lines);
            end = start + consumed_lines;
        }

        let syntax = input.source.prefix_syntax(
            &self.ranges,
            self.ranges
                .iter()
                .enumerate()
                .map(|(index, range)| input.lines[start + index].start..range.start),
            budget,
        )?;
        let span = input
            .source
            .source_span(input.lines[start].start..input.lines[end - 1].end)?;
        let node = DraftNode::new(span, payload, children.into_content()).with_syntax(syntax);

        Ok((end, node))
    }
}
