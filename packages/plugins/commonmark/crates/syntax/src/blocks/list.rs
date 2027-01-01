mod item;
mod marker;

use super::{
    Interrupt,
    markers::{blank, thematic},
};
use markdown_commonmark_contracts::List;
use markdown_parser::ParseError;
use markdown_parser::rules::Budget;
use markdown_parser::rules::block::{
    BlockInput, BlockProbe, BlockStart, CompletedBlock, ContainerInput, DraftNode, LineIndex,
    ResolvedBlock,
};
use marker::ListMarker;

pub(super) fn interrupts(probe: &mut BlockProbe<'_>) -> Result<bool, ParseError> {
    let line = probe.line();

    Ok(ListMarker::parse(line).is_some_and(|marker| {
        matches!(
            probe.context::<Interrupt>(),
            Some(Interrupt::QuoteContinuation | Interrupt::LazyContinuation)
        ) || (marker.can_interrupt_paragraph() && !blank(&line[marker.content_offset..]))
    }))
}

fn opening(input: &BlockInput<'_>, index: LineIndex) -> Option<ListMarker> {
    let line = input.line(index);
    ListMarker::parse(line).filter(|_| !input.has_rule(crate::rules::THEMATIC) || !thematic(line))
}

pub(super) fn parse(
    input: &BlockInput<'_>,
    _budget: &mut Budget,
) -> Result<Option<BlockStart>, ParseError> {
    Ok(opening(input, input.start)
        .map(|marker| BlockStart::container(move |input, budget| finish(input, marker, budget))))
}

fn finish(
    input: &ContainerInput<'_>,
    mut marker: ListMarker,
    budget: &mut Budget,
) -> Result<CompletedBlock, ParseError> {
    let kind = marker.kind;
    let mut end = input.start;
    let mut children = vec![];
    let mut tight = true;

    loop {
        let item = item::parse(input, end, &marker, budget)?;
        end = item.end;
        children.push(item.node);

        if item.rejected_continuation {
            break;
        }

        tight &= item.tight;

        if end == input.lines.end() || input.is_continuation(end) {
            break;
        }

        let Some(sibling) = opening(input, end).filter(|other| marker.same_list(other)) else {
            break;
        };

        marker = sibling;
    }

    let node = DraftNode::after_children(
        input.span_until(end)?,
        List { kind, tight },
        children,
        apply_item_spacing,
    );

    Ok(CompletedBlock::node(end, node))
}

fn apply_item_spacing(list: &mut List, items: &[ResolvedBlock]) {
    let loose = items.iter().any(|item| {
        item.metadata::<super::policy::BlockSpacing>()
            .is_some_and(|spacing| spacing.loose)
    });

    list.tight &= !loose;
}
