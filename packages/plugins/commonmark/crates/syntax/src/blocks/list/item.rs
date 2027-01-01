use super::marker::ListMarker;
use crate::blocks::{
    Interrupt,
    markers::{blank, next_nonblank},
};
use markdown_commonmark_contracts::ListItem;
use markdown_parser::rules::Budget;
use markdown_parser::rules::block::{BlockInput, ContainerInput, DraftNode, LineIndex};
use markdown_parser::source::ViewRange;
use markdown_parser::syntax::MarkerKind;
use markdown_parser::{AnyPayload, ParseError};
use std::ops::Range;

pub(super) struct Item {
    pub end: LineIndex,
    pub node: DraftNode,
    pub tight: bool,
    pub rejected_continuation: bool,
}

pub(super) fn parse(
    input: &ContainerInput<'_>,
    start: LineIndex,
    marker: &ListMarker,
    budget: &mut Budget,
) -> Result<Item, ParseError> {
    let lines = input.lines;
    let first = &lines[start];
    let content = &input.lookahead(start, budget)?[marker.content_offset..];
    let content_start = first.start + marker.content_offset;

    let content_end = if content.is_empty()
        && (start + 1 == lines.end() || blank(input.lookahead(start + 1, budget)?))
    {
        content_start
    } else {
        first.end
    };

    let mut body = Body {
        ranges: vec![content_start..content_end],
        continuations: Vec::new(),
    };

    let (mut end, tight) = body.collect(input, start + 1, marker, blank(content), budget)?;
    let children = input.children(&body.ranges, &body.continuations, budget)?;

    // Trailing blank lines may lie outside the body. Only a rejected continuation
    // shortens the parent interval.
    let consumed = children.consumed_lines();
    let rejected_continuation = consumed < body.ranges.len();

    if rejected_continuation {
        body.ranges.truncate(consumed);
        end = start + consumed;
    }

    let mut syntax = input.source.prefix_syntax(
        &body.ranges,
        body.ranges
            .iter()
            .enumerate()
            .map(|(index, range)| lines[start + index].start..range.start),
        budget,
    )?;

    if let Some(syntax) = &mut syntax {
        let range = first.start + marker.range.start..first.start + marker.range.end;
        syntax.markers.extend(
            input
                .source
                .syntax_markers(&[(MarkerKind::Open, range)], budget)?,
        );
    }

    budget.token()?;
    let span = input.source.source_span(first.start..lines[end - 1].end)?;
    let node =
        DraftNode::projected(span, AnyPayload::new(ListItem {}), children).with_syntax(syntax);

    Ok(Item {
        end,
        node,
        tight,
        rejected_continuation,
    })
}

struct Body {
    ranges: Vec<ViewRange>,
    continuations: Vec<LineIndex>,
}

impl Body {
    fn push_continuation(&mut self, range: ViewRange) {
        self.continuations.push(LineIndex::new(self.ranges.len()));
        self.ranges.push(range);
    }

    fn push_blanks(&mut self, input: &BlockInput<'_>, lines: Range<LineIndex>, indent: usize) {
        // Preserve spaces beyond the list prefix inside literal blocks.
        for line in &input.lines[lines] {
            let remove = input.source[line.clone()]
                .bytes()
                .take(indent)
                .take_while(|&b| b == b' ')
                .count();
            self.ranges.push(line.start + remove..line.end);
        }
    }

    fn collect(
        &mut self,
        input: &BlockInput<'_>,
        mut index: LineIndex,
        marker: &ListMarker,
        first_blank: bool,
        budget: &mut Budget,
    ) -> Result<(LineIndex, bool), ParseError> {
        let lines = input.lines;
        let indent = marker.continuation_indent;

        while index < lines.end() {
            let text = input.lookahead(index, budget)?;

            if blank(text) {
                let next = next_nonblank(input, index + 1, budget)?.unwrap_or(lines.end());

                if !first_blank {
                    self.push_blanks(input, index..next, indent);
                }

                if next == lines.end() {
                    return Ok((next, true));
                }

                let next_line = input.line(next);

                if !first_blank && indented(next_line, indent) {
                    index = next;
                    continue;
                }

                let sibling =
                    ListMarker::parse(next_line).is_some_and(|other| marker.same_list(&other));
                return Ok((next, !sibling));
            }

            let line = &lines[index];

            if input.is_continuation(index) {
                // The outer container may reject the entire line, including its indentation.
                self.push_continuation(line.clone());
            } else if indented(text, indent) {
                self.ranges.push(line.start + indent..line.end);
            } else if !input.interrupts(index, Interrupt::LazyContinuation, budget)? {
                self.push_continuation(line.clone());
            } else {
                break;
            }

            index += 1;
        }

        Ok((index, true))
    }
}

fn indented(line: &str, indent: usize) -> bool {
    line.as_bytes()
        .get(..indent)
        .is_some_and(|prefix| prefix.iter().all(|&byte| byte == b' '))
}
