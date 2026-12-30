use crate::inlines::entities::unescape;
use markdown_commonmark_contracts::CodeBlock;
use markdown_parser::rules::Budget;
use markdown_parser::rules::block::{BlockInput, BlockStart, DraftNode};
use markdown_parser::syntax::MarkerKind;
use markdown_parser::{AnyPayload, ParseError};
use std::ops::Range;

pub(super) struct Fence {
    marker: u8,
    width: usize,
    indent: usize,
    info: Range<usize>,
}

impl Fence {
    pub fn opening(line: &str) -> Option<Self> {
        let text = line.trim_start_matches(' ');
        let indent = line.len() - text.len();
        if indent > 3 {
            return None;
        }

        let marker = *text.as_bytes().first()?;
        if !matches!(marker, b'~' | b'`') {
            return None;
        }

        let width = text.bytes().take_while(|&byte| byte == marker).count();
        if width < 3 {
            return None;
        }

        let rest = text[width..].trim_end_matches([' ', '\t']);
        if marker == b'`' && rest.contains('`') {
            return None;
        }

        let end = indent + width + rest.len();
        let start = end - rest.trim_start_matches([' ', '\t']).len();

        Some(Self {
            marker,
            width,
            indent,
            info: start..end,
        })
    }

    fn closes(&self, line: &str) -> bool {
        Self::opening(line).is_some_and(|closing| {
            closing.marker == self.marker && closing.width >= self.width && closing.info.is_empty()
        })
    }
}

pub(super) fn parse(
    input: &BlockInput<'_>,
    budget: &mut Budget,
) -> Result<Option<BlockStart>, ParseError> {
    let Some(fence) = Fence::opening(input.current()) else {
        return Ok(None);
    };

    let source = input.source;
    let lines = input.lines;
    let opening = &lines[input.start];
    let info = source.literal(opening.start + fence.info.start..opening.start + fence.info.end)?;
    let info = unescape(&info).into_owned();
    let mut literal = String::new();
    let mut body = Vec::new();
    let mut markers = Vec::new();

    if source.captures_syntax() {
        markers.push((MarkerKind::Open, opening.clone()));
    }

    let mut end = input.start + 1;

    while end < lines.end() {
        let text = input.lookahead(end, budget)?;
        let line = &lines[end];
        end += 1;

        if fence.closes(text) {
            if source.captures_syntax() {
                markers.push((MarkerKind::Close, line.clone()));
            }

            break;
        }

        let remove = text
            .bytes()
            .take(fence.indent)
            .take_while(|&byte| byte == b' ')
            .count();
        let content = line.start + remove..line.end;
        literal.push_str(&source.literal(content.clone())?);

        if source.captures_syntax() {
            body.push(content);
        }
    }

    let code = CodeBlock {
        fenced: true,
        info,
        literal,
    };
    let node = DraftNode::leaf(input.span_until(end)?, AnyPayload::new(code))
        .with_syntax(source.syntax(&body, &markers, budget)?);

    Ok(Some(BlockStart::node(end, node)))
}
