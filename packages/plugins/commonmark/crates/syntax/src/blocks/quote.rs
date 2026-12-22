use super::{Interrupt, markers::*};
use markdown_commonmark_contracts::Blockquote;
use markdown_parser::rules::Budget;
use markdown_parser::rules::block::{BlockInput, BlockMatch, LineIndex, LinePrefix};
use markdown_parser::{AnyPayload, ParseError};

pub fn parse(
    input: &BlockInput<'_>,
    _budget: &mut Budget,
) -> Result<Option<BlockMatch>, ParseError> {
    Ok(quote(input.current()).map(|_| {
        BlockMatch::container(|input, budget| {
            input.prefixed(AnyPayload::new(Blockquote {}), prefix, budget)
        })
    }))
}

fn prefix(input: &BlockInput<'_>, index: LineIndex) -> LinePrefix {
    let line = input.line(index);

    if let Some(width) = quote(line) {
        LinePrefix::Strip(width)
    } else if !blank(line) && !input.interrupts(index, Interrupt::QuoteContinuation) {
        LinePrefix::Continuation
    } else {
        LinePrefix::End
    }
}
