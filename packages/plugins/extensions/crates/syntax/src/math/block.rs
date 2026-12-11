use super::BlockMath;
use markdown_parser::ParseError;
use markdown_parser::rules::Budget;
use markdown_parser::rules::block::BlockInput;
use markdown_parser::rules::block::LineIndex;
use markdown_parser::rules::block::{BlockMatch, DraftNode};

pub(super) fn opening(line: &str) -> Option<usize> {
    let text = line.trim_start_matches(' ');
    let indent = line.len() - text.len();
    (indent <= 3 && text.starts_with("$$")).then_some(indent + 2)
}

fn closing(line: &str) -> Option<&str> {
    line.trim_end().strip_suffix("$$")
}

pub(super) fn parse(
    input: &BlockInput<'_>,
    budget: &mut Budget,
) -> Result<Option<BlockMatch>, ParseError> {
    let Some(offset) = opening(input.current()) else {
        return Ok(None);
    };

    let rest = &input.current()[offset..];

    let source = input.source;
    let lines = input.lines;
    let first = input.start;
    let mut body = vec![];

    let mut markers = vec![(
        markdown_parser::syntax::MarkerKind::Open,
        lines[first].start..lines[first].start + offset,
    )];

    let (end, tex) = if let Some(inner) = closing(rest) {
        let start = lines[first].start + offset;
        body.push(start..start + inner.len());

        markers.push((
            markdown_parser::syntax::MarkerKind::Close,
            start + inner.len()..lines[first].end,
        ));

        (
            first + 1,
            source.literal(start..start + inner.len())?.into_owned(),
        )
    } else {
        multiline_tex(input, rest, offset, &mut body, &mut markers)?
    };

    let node = DraftNode::leaf(
        input.span_until(end)?,
        markdown_parser::AnyPayload::new(BlockMath { tex }),
    )
    .with_syntax(source.syntax(&body, &markers, budget)?);

    Ok(Some(BlockMatch::node(end, node)))
}

fn multiline_tex(
    input: &BlockInput<'_>,
    first_line: &str,
    offset: usize,
    body: &mut Vec<markdown_parser::source::ViewRange>,
    markers: &mut Vec<(
        markdown_parser::syntax::MarkerKind,
        markdown_parser::source::ViewRange,
    )>,
) -> Result<(LineIndex, String), ParseError> {
    let source = input.source;
    let lines = input.lines;
    let first = input.start;
    let start = lines[first].start + offset;
    let mut end = first + 1;
    let mut tex = source
        .literal(start..start + first_line.len())?
        .into_owned();

    if source.captures_syntax() {
        body.push(start..lines[first].end);
    }

    tex.push('\n');

    while end < lines.end() {
        let next = input.line(end);
        let start = lines[end].start;
        end += 1;

        if let Some(inner) = closing(next) {
            if source.captures_syntax() {
                body.push(start..start + inner.len());

                markers.push((
                    markdown_parser::syntax::MarkerKind::Close,
                    start + inner.len()..lines[end - 1].end,
                ));
            }

            tex.push_str(&source.literal(start..start + inner.len())?);
            break;
        }

        tex.push_str(&source.literal(start..start + next.len())?);

        if source.captures_syntax() {
            body.push(start..lines[end - 1].end);
        }

        tex.push('\n');
    }

    Ok((end, tex))
}
