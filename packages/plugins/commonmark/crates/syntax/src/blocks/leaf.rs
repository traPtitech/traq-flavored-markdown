use super::markers::*;

use markdown_parser::AnyPayload;
use markdown_parser::ParseError;
use markdown_parser::rules::Budget;
use markdown_parser::rules::block::{BlockInput, BlockStart, DraftNode, LineIndex};
use markdown_parser::syntax::MarkerKind;

pub(super) fn indented(
    input: &BlockInput<'_>,
    budget: &mut Budget,
) -> Result<Option<BlockStart>, ParseError> {
    if blank(input.current()) || !input.current().starts_with("    ") {
        return Ok(None);
    }

    let (end, literal) = indented_content(input, budget)?;
    let source = input.source;
    let lines = input.lines;
    let first = input.start;
    let mut body = vec![];
    let mut prefixes = vec![];

    if source.captures_syntax() {
        for line in &lines[first..end] {
            let raw = &source[line.clone()];
            let remove = 4.min(raw.len() - raw.trim_start_matches(' ').len());
            body.push(line.start + remove..line.end);
            prefixes.push(line.start..line.start + remove);
        }
    }

    let syntax = source.prefix_syntax(&body, prefixes, budget)?;

    Ok(Some(BlockStart::node(
        end,
        DraftNode::leaf(
            input.span_until(end)?,
            AnyPayload::new(markdown_commonmark_contracts::CodeBlock {
                fenced: false,
                info: String::new(),
                literal,
            }),
        )
        .with_syntax(syntax),
    )))
}

fn indented_content(
    input: &BlockInput<'_>,
    budget: &mut Budget,
) -> Result<(LineIndex, String), ParseError> {
    let source = input.source;
    let lines = input.lines;

    let mut end = input.start;
    let mut literal = String::new();

    // A blank line belongs to an indented block only when another indented
    // line follows it.
    while end < lines.end() {
        budget.spend(lines[end].end - lines[end].start)?;
        let raw = &source[lines[end].clone()];

        if blank(input.line(end)) {
            let next = next_nonblank(input, end + 1, budget)?;

            if let Some(next) = next.filter(|&i| input.line(i).starts_with("    ")) {
                // Consume the whole inspected run instead of searching it again
                // for every blank line.
                for line in &lines[end..next] {
                    budget.spend(line.end - line.start)?;
                    let raw = &source[line.clone()];
                    let remove = 4.min(raw.len() - raw.trim_start_matches(' ').len());
                    literal.push_str(&source.literal(line.start + remove..line.end)?);
                }

                end = next;
                continue;
            }

            break;
        }

        if raw.starts_with("    ") {
            literal.push_str(&source.literal(lines[end].start + 4..lines[end].end)?);
            end += 1;
        } else {
            break;
        }
    }

    if !literal.ends_with('\n') {
        literal.push('\n');
    }

    Ok((end, literal))
}

pub(super) fn atx(
    input: &BlockInput<'_>,
    budget: &mut Budget,
) -> Result<Option<BlockStart>, ParseError> {
    let Some((level, prefix)) = heading(input.current()) else {
        return Ok(None);
    };

    let source = input.source;
    let line = &input.lines[input.start];

    let mut end = line.start
        + input
            .current()
            .trim_end_matches(ascii_space)
            .len()
            .max(prefix);

    let text = &source[line.start + prefix..end];
    let without = text.trim_end_matches('#');

    if without.is_empty() || without.ends_with([' ', '\t']) {
        end = line.start + prefix + without.trim_end_matches(ascii_space).len();
    }

    let view = source.join(&[line.start + prefix..end])?;

    let syntax = source.syntax(
        &[line.start + prefix..end],
        &[
            (MarkerKind::Open, line.start..line.start + prefix),
            (MarkerKind::Close, end..line.start + input.current().len()),
        ],
        budget,
    )?;

    Ok(Some(BlockStart::node(
        input.start + 1,
        DraftNode::inline(
            source.source_span(line.start..line.end)?,
            AnyPayload::new(markdown_commonmark_contracts::Heading { level }),
            view,
        )
        .with_syntax(syntax),
    )))
}

pub(super) fn thematic_break(
    input: &BlockInput<'_>,
    budget: &mut Budget,
) -> Result<Option<BlockStart>, ParseError> {
    if !thematic(input.current()) {
        return Ok(None);
    }

    let line = &input.lines[input.start];

    let marker = input
        .current()
        .chars()
        .filter(|ch| !ch.is_ascii_whitespace())
        .collect();

    Ok(Some(BlockStart::node(
        input.start + 1,
        DraftNode::leaf(
            input.source.source_span(line.start..line.end)?,
            AnyPayload::new(markdown_commonmark_contracts::ThematicBreak { marker }),
        )
        .with_syntax(input.source.syntax(
            &[],
            &[(MarkerKind::Separator, line.clone())],
            budget,
        )?),
    )))
}
