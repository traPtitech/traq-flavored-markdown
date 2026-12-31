use super::{Cell, HeaderRow, Row, Table, cells};
use markdown_extensions_contracts::TableAlignments;
use markdown_syntax::Interrupt;

use markdown_parser::ParseError;
use markdown_parser::rules::Budget;
use markdown_parser::rules::block::{BlockInput, BlockStart, DraftNode, LineIndex};

pub(super) fn parse(
    input: &BlockInput<'_>,
    budget: &mut Budget,
) -> Result<Option<BlockStart>, ParseError> {
    let first = input.start;

    if first + 1 >= input.lines.end() || !cells::can_start(input.current()) {
        return Ok(None);
    }

    let mut alignments = Vec::new();

    let delimiter = input.lookahead(first + 1, budget)?;

    if !cells::scan_header(input.current(), delimiter, |alignment| {
        alignments.push(alignment);
    }) {
        return Ok(None);
    }

    let Ok(alignments) = TableAlignments::try_from(alignments) else {
        return Ok(None);
    };

    let width = alignments.as_inner().len();
    let mut children = vec![row(input, first, width, true, budget)?];
    let mut end = first + 2;

    while end < input.lines.end()
        && !input.interrupts(end, Interrupt::BlockBody, budget)?
        && !input.line(end).starts_with("    ")
    {
        children.push(row(input, end, width, false, budget)?);
        end += 1;
    }

    let node = DraftNode::nodes(
        input.span_until(end)?,
        markdown_parser::AnyPayload::new(Table { alignments }),
        children,
    )
    .with_syntax(input.source.syntax(
        &[],
        &[(
            markdown_parser::syntax::MarkerKind::Separator,
            input.lines[first + 1].clone(),
        )],
        budget,
    )?);

    Ok(Some(BlockStart::node(end, node)))
}

fn row(
    input: &BlockInput<'_>,
    index: LineIndex,
    width: usize,
    header: bool,
    budget: &mut Budget,
) -> Result<DraftNode, ParseError> {
    let source = input.source;
    let line = &input.lines[index];
    let mut columns = cells::columns(input.line(index));

    let mut children = vec![];

    budget.token()?;

    for _ in 0..width {
        budget.token()?;

        let range = columns
            .next()
            .map_or(line.end.get()..line.end.get(), |column| {
                line.start.get() + column.start..line.start.get() + column.end
            });

        children.push(cell(input, range)?);
    }

    Ok(DraftNode::nodes(
        source.source_span(line.start..line.end)?,
        if header {
            markdown_parser::AnyPayload::new(HeaderRow {})
        } else {
            markdown_parser::AnyPayload::new(Row {})
        },
        children,
    ))
}

fn cell(input: &BlockInput<'_>, range: std::ops::Range<usize>) -> Result<DraftNode, ParseError> {
    let source = input.source;
    let raw = &source.text()[range.clone()];
    let start = range.start + raw.len() - raw.trim_start().len();
    let end = (range.start + raw.trim_end().len()).max(start);

    let content = source.range(start..end)?;

    // Every pipe inside a column has already passed the escape parity check.
    let mut pipes = source.text()[start..end].match_indices('|').peekable();
    let view = if pipes.peek().is_none() {
        source.join(std::slice::from_ref(&content))?
    } else {
        let mut pieces = Vec::new();
        let mut begin = start;

        for (index, _) in pipes {
            let pipe = start + index;
            pieces.push(source.range(begin..pipe - 1)?);
            begin = pipe;
        }

        pieces.push(source.range(begin..end)?);
        source.join(&pieces)?
    };

    Ok(DraftNode::inline(
        source.source_span(content)?,
        markdown_parser::AnyPayload::new(Cell {}),
        view,
    ))
}
