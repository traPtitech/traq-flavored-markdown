use super::Interrupt;
use super::markers::blank;
use crate::destination::Destination;
use crate::references;
use markdown_parser::ParseError;
use markdown_parser::rules::Budget;
use markdown_parser::rules::block::{BlockInput, BlockStart, CompletedBlock, LineIndex};
use markdown_parser::source::ViewOffset;
use std::borrow::Cow;

struct DefinitionMatch {
    end: LineIndex,
    label: String,
    destination: Destination,
}

pub(super) fn parse(
    input: &BlockInput<'_>,
    budget: &mut Budget,
) -> Result<Option<BlockStart>, ParseError> {
    let line = input.current();

    if line.starts_with("    ") || !line.trim_start_matches([' ', '\t']).starts_with('[') {
        return Ok(None);
    }

    let lines = input.lines;

    let Some(DefinitionMatch {
        mut end,
        label,
        destination,
    }) = find_definition(input, budget)?
    else {
        return Ok(None);
    };

    let markers = input.source.syntax_markers(
        &[(
            markdown_parser::syntax::MarkerKind::Definition,
            lines[input.start].start..lines[end - 1].end,
        )],
        budget,
    )?;

    if end < lines.end() && blank(input.line(end)) {
        end += 1;
    }

    let completed = CompletedBlock::ignore(end)
        .with_detached_markers(markers)
        .on_accept(move |state, _| {
            state
                .get_or_default::<references::ReferenceMap>()
                .insert(label, destination);

            Ok(())
        });

    Ok(Some(BlockStart::Complete(completed)))
}

fn find_definition(
    input: &BlockInput<'_>,
    budget: &mut Budget,
) -> Result<Option<DefinitionMatch>, ParseError> {
    let first = input.start;
    let start = input.lines[first].start;
    let text = &input.source[start..input.lines[input.lines.end() - 1].end];

    let Some(mut value) = references::definition(text, budget)? else {
        return Ok(None);
    };

    let end_line = |end: ViewOffset| {
        first + input.lines[first..].partition_point(|line| line.start - start < end.get())
    };

    let mut end = end_line(value.end);

    // Only inspect the lines actually used by this candidate. A block interrupt
    // can truncate a multiline title, requiring at most one shorter parse.
    for line in input.lines.indices(first + 1..end) {
        budget.spend(1)?;

        if input.interrupts(line, Interrupt::Reference) {
            let boundary = input.lines[line].start - start;

            let Some(shorter) = references::definition(&text[..boundary], budget)? else {
                return Ok(None);
            };

            value = shorter;
            end = end_line(value.end);
            break;
        }
    }

    // Restore authored tabs only within the accepted prefix, never by copying
    // an ever-growing candidate or the remainder of the document.
    let literal = input.source.literal(start..input.lines[end - 1].end)?;

    let (label, destination) = match literal {
        Cow::Borrowed(_) => value.resolve(),
        Cow::Owned(literal) => {
            let Some(restored) = references::definition(&literal, budget)? else {
                return Ok(None);
            };

            restored.resolve()
        }
    };

    Ok(Some(DefinitionMatch {
        end,
        label,
        destination,
    }))
}
