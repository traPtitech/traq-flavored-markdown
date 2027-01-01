use super::Interrupt;
use super::markers::*;
use markdown_parser::rules::Budget;
use markdown_parser::rules::block::{BlockInput, CompletedBlock, DraftNode};
use markdown_parser::{AnyPayload, ParseError};

pub(super) fn finish(
    input: &BlockInput<'_>,
    budget: &mut Budget,
    setext: bool,
) -> Result<CompletedBlock, ParseError> {
    let source = input.source;
    let lines = input.lines;
    let first = input.start;
    let mut end = first + 1;
    let mut level = None;

    while end < lines.end() {
        if !input.is_continuation(end) {
            if setext {
                level = underline(input.line(end));
            }

            if level.is_some() || input.interrupts(end, Interrupt::Paragraph, budget)? {
                break;
            }
        }

        end += 1;
    }

    let raw = &source[lines[first].start..lines[end - 1].end];
    let start = lines[first].start + raw.len() - raw.trim_start_matches(ascii_space).len();
    let finish = lines[end - 1].start + input.line(end - 1).trim_end_matches(ascii_space).len();
    let view = source.join(&[start..finish.max(start)])?;

    // A setext underline is consumed as part of the paragraph's heading.
    let mut markers = vec![];

    let payload = if let Some(level) = level {
        markers.push((
            markdown_parser::syntax::MarkerKind::Close,
            lines[end].clone(),
        ));

        end += 1;
        AnyPayload::new(markdown_commonmark_contracts::Heading { level })
    } else {
        AnyPayload::new(markdown_commonmark_contracts::Paragraph {})
    };

    Ok(CompletedBlock::node(
        end,
        DraftNode::inline(input.span_until(end)?, payload, view).with_syntax(source.syntax(
            &[start..finish.max(start)],
            &markers,
            budget,
        )?),
    ))
}
