use markdown_commonmark_contracts::{BulletMarker, ListKind, OrderedDelimiter, OrderedListStart};
use std::ops::Range;

pub(super) struct ListMarker {
    pub kind: ListKind,
    pub range: Range<usize>,
    pub content_offset: usize,
    pub continuation_indent: usize,
}

impl ListMarker {
    pub fn parse(line: &str) -> Option<Self> {
        let text = line.trim_start_matches(' ');
        let indent = line.len() - text.len();
        if indent > 3 {
            return None;
        }

        let (kind, width) = parse_kind(text)?;
        let rest = &text[width..];
        if !rest.is_empty() && !rest.starts_with([' ', '\t']) {
            return None;
        }

        let spaces = rest
            .bytes()
            .take(5)
            .take_while(|byte| matches!(byte, b' ' | b'\t'))
            .count();

        // Empty items still require one column of indentation on following lines.
        let padding = if spaces > 4 || spaces == rest.len() {
            1
        } else {
            spaces
        };
        let end = indent + width;

        Some(Self {
            kind,
            range: indent..end,
            content_offset: end + spaces.min(padding),
            continuation_indent: end + padding,
        })
    }

    pub fn can_interrupt_paragraph(&self) -> bool {
        match self.kind {
            ListKind::Bullet { .. } => true,
            ListKind::Ordered { start, .. } => start.into_inner() == 1,
        }
    }

    pub fn same_list(&self, other: &Self) -> bool {
        match (self.kind, other.kind) {
            (ListKind::Ordered { delimiter: a, .. }, ListKind::Ordered { delimiter: b, .. }) => {
                a == b
            }
            (ListKind::Bullet { marker: a }, ListKind::Bullet { marker: b }) => a == b,
            _ => false,
        }
    }
}

fn parse_kind(text: &str) -> Option<(ListKind, usize)> {
    let marker = match text.as_bytes().first()? {
        b'-' => BulletMarker::Dash,
        b'+' => BulletMarker::Plus,
        b'*' => BulletMarker::Asterisk,
        b'0'..=b'9' => {
            let digits = text.bytes().take(9).take_while(u8::is_ascii_digit).count();
            let delimiter = match text.as_bytes().get(digits)? {
                b'.' => OrderedDelimiter::Period,
                b')' => OrderedDelimiter::Parenthesis,
                _ => return None,
            };

            let start = OrderedListStart::try_from(text[..digits].parse::<u32>().ok()?).ok()?;
            return Some((ListKind::Ordered { start, delimiter }, digits + 1));
        }
        _ => return None,
    };

    Some((ListKind::Bullet { marker }, 1))
}
