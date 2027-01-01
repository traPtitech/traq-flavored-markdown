use super::{Interrupt, markers::*};
use markdown_commonmark_contracts::Blockquote;
use markdown_parser::rules::Budget;
use markdown_parser::rules::block::{BlockInput, BlockStart, LineIndex, LinePrefix};
use markdown_parser::{AnyPayload, ParseError};

pub fn parse(
    input: &BlockInput<'_>,
    _budget: &mut Budget,
) -> Result<Option<BlockStart>, ParseError> {
    Ok(quote(input.current()).map(|_| {
        BlockStart::container(|input, budget| {
            input.prefixed(AnyPayload::new(Blockquote {}), prefix, budget)
        })
    }))
}

fn prefix(
    input: &BlockInput<'_>,
    index: LineIndex,
    budget: &mut Budget,
) -> Result<LinePrefix, ParseError> {
    let line = input.line(index);

    Ok(if let Some(width) = quote(line) {
        LinePrefix::Strip(width)
    } else if !blank(line) && !input.interrupts(index, Interrupt::QuoteContinuation, budget)? {
        LinePrefix::Continuation
    } else {
        LinePrefix::End
    })
}
