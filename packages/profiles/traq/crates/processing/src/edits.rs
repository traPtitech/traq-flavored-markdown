//! Apply source replacements independently of AST traversal order.
use markdown_ast::{SourceEdit, SourceText};
use std::cmp::Reverse;

/// Keep the first replacement of equal ranges and prefer enclosing ranges.
/// A zero-width insertion at the end of a replacement is a separate edit.
pub(crate) fn apply(source: &str, mut edits: Vec<SourceEdit<'_>>) -> crate::Result<String> {
    let source = SourceText::new(source);

    edits.sort_by_key(|edit| (edit.span.start, Reverse(edit.span.end)));

    // Even discarded inner ranges must be valid UTF-8 boundaries.
    for edit in &edits {
        source.slice(edit.span)?;
    }

    edits.dedup_by(|next, previous| {
        let span = next.span;
        span == previous.span || (span.start < previous.span.end && span.end <= previous.span.end)
    });

    source.replace(&edits).map_err(Into::into)
}

#[cfg(test)]
mod tests {
    use super::*;
    use markdown_ast::{SourceError, Span};

    #[test]
    fn edits_are_ordered_bounded_and_outermost() {
        let edit = |start, end, text| SourceEdit::new(Span { start, end }, text);

        assert_eq!(
            apply("", vec![edit(0, 0, "first"), edit(0, 0, "duplicate")]),
            Ok("first".into())
        );

        assert_eq!(
            apply(
                "あいうえ",
                vec![
                    edit(6, 9, "C"),
                    edit(0, 6, "AB"),
                    edit(0, 3, "A"),
                    edit(0, 6, "duplicate")
                ]
            ),
            Ok("ABCえ".into())
        );

        assert_eq!(
            apply("abcd", vec![edit(0, 3, "x"), edit(2, 4, "y")]),
            Err(crate::Error::Source(SourceError::OverlappingEdits {
                index: 1,
                span: Span { start: 2, end: 4 },
                previous_end: 3
            }))
        );

        assert_eq!(
            apply(
                "abc",
                vec![edit(0, 3, "x"), edit(1, 1, "hidden"), edit(3, 3, "!")]
            ),
            Ok("x!".into())
        );

        assert_eq!(
            apply("あ", vec![edit(0, 3, "x"), edit(1, 2, "invalid")]),
            Err(crate::Error::Source(SourceError::InvalidSpan {
                span: Span { start: 1, end: 2 }
            }))
        );

        for (start, end) in [(1, 3), (3, 1), (0, 4)] {
            assert_eq!(
                apply("あ", vec![edit(start, end, "x")]),
                Err(crate::Error::Source(SourceError::InvalidSpan {
                    span: Span { start, end }
                }))
            );
        }
    }
}
