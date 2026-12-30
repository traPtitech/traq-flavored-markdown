use super::BlockMath;
use markdown_parser::rules::Budget;
use markdown_parser::rules::block::{BlockInput, BlockStart, DraftNode};
use markdown_parser::syntax::MarkerKind;
use markdown_parser::{AnyPayload, ParseError};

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
) -> Result<Option<BlockStart>, ParseError> {
    let Some(offset) = opening(input.current()) else {
        return Ok(None);
    };

    let source = input.source;
    let lines = input.lines;
    let first = input.start;
    let mut end = first;
    let mut tex = String::new();
    let mut body = Vec::new();
    let mut markers = Vec::new();

    if source.captures_syntax() {
        let start = lines[first].start;
        markers.push((MarkerKind::Open, start..start + offset));
    }

    while end < lines.end() {
        let line = &lines[end];
        let (start, text) = if end == first {
            (line.start + offset, &input.current()[offset..])
        } else {
            (line.start, input.lookahead(end, budget)?)
        };

        end += 1;

        if let Some(inner) = closing(text) {
            let close = start + inner.len();
            tex.push_str(&source.literal(start..close)?);

            if source.captures_syntax() {
                body.push(start..close);
                markers.push((MarkerKind::Close, close..line.end));
            }

            break;
        }

        tex.push_str(&source.literal(start..start + text.len())?);
        tex.push('\n');

        if source.captures_syntax() {
            body.push(start..line.end);
        }
    }

    let node = DraftNode::leaf(input.span_until(end)?, AnyPayload::new(BlockMath { tex }))
        .with_syntax(source.syntax(&body, &markers, budget)?);

    Ok(Some(BlockStart::node(end, node)))
}
