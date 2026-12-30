use super::container::ContainerBody;
use super::{Interrupt, markers::*};
use markdown_commonmark_contracts::{BulletMarker, List, ListItem, ListKind, OrderedDelimiter};
use markdown_parser::rules::Budget;
use markdown_parser::rules::block::{
    BlockInput, BlockProbe, BlockStart, CompletedBlock, ContainerInput, DraftNode, LineIndex,
    ResolvedBlock,
};
use markdown_parser::source::ViewRange;
use markdown_parser::{AnyPayload, ParseError};

pub(super) fn interrupts(probe: &mut BlockProbe<'_>) -> Result<bool, ParseError> {
    let line = probe.line();

    Ok(item(line).is_some_and(|marker| {
        matches!(
            probe.context::<Interrupt>(),
            Some(Interrupt::QuoteContinuation | Interrupt::LazyContinuation)
        ) || ((!marker.ordered || marker.start == 1) && !blank(&line[marker.content..]))
    }))
}

pub(super) fn parse(
    input: &BlockInput<'_>,
    _budget: &mut Budget,
) -> Result<Option<BlockStart>, ParseError> {
    Ok(item(input.current())
        .filter(|_| !input.has_rule(crate::rules::THEMATIC) || !thematic(input.current()))
        .map(|marker| BlockStart::container(move |input, budget| finish(input, marker, budget))))
}

fn finish(
    input: &ContainerInput<'_>,
    mut marker: Marker,
    budget: &mut Budget,
) -> Result<CompletedBlock, ParseError> {
    let source = input.source;
    let lines = input.lines;
    let kind = list_kind(&marker);

    let mut i = input.start;
    let mut children = vec![];
    let mut tight = true;

    loop {
        budget.spend(lines[i].end - lines[i].start)?;

        let item_start = i;
        let first_content = &content(source, &lines[i])[marker.content..];

        let end = if first_content.is_empty()
            && (i + 1 == lines.end() || blank(content(source, &lines[i + 1])))
        {
            lines[i].start + marker.content
        } else {
            lines[i].end
        };

        let mut body = ContainerBody::default();
        body.ranges.push(lines[i].start + marker.content..end);
        i += 1;

        let (next, item_tight) =
            collect_continuation(input, &marker, first_content, i, &mut body, budget)?;

        // Blank continuation lines still lose the list's indentation,
        // including when they become literal content of a fenced block.
        unindent_blank_continuations(source, marker.width, &mut body.ranges, budget)?;
        let (end, mut node) = body.finish(
            input,
            item_start,
            next,
            AnyPayload::new(ListItem {}),
            budget,
        )?;

        if let Some(syntax) = &mut node.syntax {
            let markers = source.syntax_markers(
                &[(
                    markdown_parser::syntax::MarkerKind::Open,
                    lines[item_start].start + marker.marker.start
                        ..lines[item_start].start + marker.marker.end,
                )],
                budget,
            )?;

            syntax.markers.extend(markers);
        }

        budget.token()?;
        children.push(node);
        i = end;

        if i < next {
            break;
        }

        tight &= item_tight;

        if i == lines.end()
            || input.is_continuation(i)
            || (input.has_rule(crate::rules::THEMATIC) && thematic(input.line(i)))
        {
            break;
        }

        let Some(sibling) = item(input.line(i)).filter(|other| same_list(&marker, other)) else {
            break;
        };

        marker = sibling;
    }

    let node = DraftNode::after_children(
        input.span_until(i)?,
        List { kind, tight },
        children,
        apply_item_spacing,
    );

    Ok(CompletedBlock::node(i, node))
}

fn same_list(marker: &Marker, other: &Marker) -> bool {
    marker.ordered == other.ordered && marker.delimiter == other.delimiter
}

fn list_kind(marker: &Marker) -> ListKind {
    if marker.ordered {
        ListKind::Ordered {
            start: marker.start,
            delimiter: if marker.delimiter == b'.' {
                OrderedDelimiter::Period
            } else {
                OrderedDelimiter::Parenthesis
            },
        }
    } else {
        ListKind::Bullet {
            marker: match marker.delimiter {
                b'-' => BulletMarker::Dash,
                b'+' => BulletMarker::Plus,
                _ => BulletMarker::Asterisk,
            },
        }
    }
}

fn collect_continuation(
    input: &BlockInput<'_>,
    marker: &Marker,
    first_content: &str,
    mut i: LineIndex,
    body: &mut ContainerBody,
    budget: &mut Budget,
) -> Result<(LineIndex, bool), ParseError> {
    let source = input.source;
    let lines = input.lines;

    let mut item_tight = true;

    while i < lines.end() {
        budget.spend(lines[i].end - lines[i].start)?;
        let continuation = content(source, &lines[i]);

        if blank(continuation) {
            let next = next_nonblank(input, i + 1, budget)?;

            let Some(next) = next else {
                if !blank(first_content) {
                    body.ranges.extend_from_slice(&lines[i..]);
                }

                return Ok((lines.end(), item_tight));
            };

            let next_line = content(source, &lines[next]);

            if blank(first_content) {
                item_tight = !item(next_line).is_some_and(|m| same_list(marker, &m));

                return Ok((next, item_tight));
            }

            let next_indent = next_line.len() - next_line.trim_start_matches(' ').len();

            if next_indent >= marker.width {
                body.ranges.extend_from_slice(&lines[i..next]);
                i = next;
                continue;
            }

            if item(next_line).is_some_and(|m| same_list(marker, &m)) {
                item_tight = false;
                body.ranges.extend_from_slice(&lines[i..next]);
            } else if !blank(first_content) {
                body.ranges.extend_from_slice(&lines[i..next]);
            }

            return Ok((next, item_tight));
        }

        let indent = continuation.len() - continuation.trim_start_matches(' ').len();

        if input.is_continuation(i) {
            // The outer container may still reject this entire line, so its
            // indentation cannot be consumed as a list prefix.
            body.push_continuation(lines[i].clone());
        } else if indent >= marker.width {
            body.ranges
                .push(lines[i].start + marker.width..lines[i].end);
        } else if !input.interrupts(i, Interrupt::LazyContinuation, budget)? {
            body.push_continuation(lines[i].clone());
        } else {
            return Ok((i, item_tight));
        }

        i += 1;
    }

    Ok((i, item_tight))
}

fn unindent_blank_continuations(
    source: &markdown_parser::source::SourceView,
    marker_width: usize,
    ranges: &mut [ViewRange],
    budget: &mut Budget,
) -> Result<(), ParseError> {
    for range in ranges.iter_mut().skip(1) {
        budget.spend(range.end - range.start)?;
        let raw = &source[range.clone()];

        if blank(raw.trim_end_matches('\n')) {
            range.start += marker_width.min(raw.len() - raw.trim_start_matches(' ').len());
        }
    }

    Ok(())
}

fn apply_item_spacing(list: &mut List, items: &[ResolvedBlock]) {
    let loose = items.iter().any(|item| {
        item.metadata::<super::policy::BlockSpacing>()
            .is_some_and(|spacing| spacing.loose)
    });

    list.tight &= !loose;
}
