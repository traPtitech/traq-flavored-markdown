use super::InlineMath;

use markdown_parser::rules::Budget;
use markdown_parser::rules::inline::InlineInput;
use markdown_parser::rules::inline::InlineMatch;
use markdown_parser::{AnyPayload, ParseError};
use markdown_syntax::inline::delimited_syntax;

pub(super) fn parse(
    input: &InlineInput<'_>,
    budget: &mut Budget,
) -> Result<Option<InlineMatch>, ParseError> {
    let pos = input.position;
    let bytes = input.source.text().as_bytes();

    if matches!(bytes.get((pos + 1).get()), Some(b' ' | b'\t')) {
        return Ok(Some(InlineMatch::literal(pos + 1)));
    }

    let (mut end, mut slashes) = (pos + 1, 0);

    while end.get() < bytes.len() {
        budget.spend(1)?;
        let byte = bytes[end.get()];

        if byte == b'$' && slashes % 2 == 0 {
            if end == pos + 1 {
                return Ok(Some(InlineMatch::literal(pos + 2)));
            }

            if matches!(bytes[(end - 1).get()], b' ' | b'\t')
                || bytes.get((end + 1).get()).is_some_and(u8::is_ascii_digit)
            {
                return Ok(Some(InlineMatch::literal(pos + 1)));
            }

            let content = pos + 1..end;
            let data = InlineMath {
                tex: input.source[content.clone()].into(),
            };

            return Ok(Some(InlineMatch::leaf_with_syntax(
                end + 1,
                AnyPayload::new(data),
                delimited_syntax(input, content, end + 1, budget)?,
            )));
        }

        slashes = if byte == b'\\' { slashes + 1 } else { 0 };
        end += 1;
    }

    Ok(Some(InlineMatch::literal(pos + 1)))
}
