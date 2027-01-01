use markdown_parser::rules::inline::{InlineAction, InlineInput, InlineMatch};
use markdown_parser::source::{ViewOffset, ViewRange};
use markdown_parser::syntax::{MarkerKind, SourceSyntax};
use markdown_parser::{AnyPayload, NodeInput, ParseError, Span, rules::Budget};

/// Capture an inline's content and both markers in source coordinates.
pub fn delimited_syntax(
    input: &InlineInput<'_>,
    content: ViewRange,
    end: ViewOffset,
    budget: &mut Budget,
) -> Result<Option<SourceSyntax>, ParseError> {
    let markers = [
        (MarkerKind::Open, input.position..content.start),
        (MarkerKind::Close, content.end..end),
    ];

    input.source.syntax(&[content], &markers, budget)
}

fn angle_content<'a>(tail: &'a str, budget: &mut Budget) -> Result<Option<&'a str>, ParseError> {
    let Some(content) = tail.strip_prefix('<') else {
        return Ok(None);
    };

    for (index, byte) in content.bytes().enumerate() {
        if byte == b'>' {
            return Ok(Some(&content[..index]));
        }

        // Failed candidates also consume work, including the first invalid byte.
        budget.spend(1)?;

        if byte <= b' ' || byte == b'<' {
            return Ok(None);
        }
    }

    Ok(None)
}

/// Match `<...>` with a plugin-defined destination policy and label.
pub fn angle_autolink(
    input: &InlineInput<'_>,
    budget: &mut Budget,
    recognize: impl FnOnce(&str, Span) -> Option<(AnyPayload, NodeInput)>,
) -> Result<Option<InlineMatch>, ParseError> {
    let Some(value) = angle_content(input.tail(), budget)? else {
        return Ok(None);
    };

    let start = input.position + 1;
    let end = start + value.len();
    let span = input.source.source_span(start..end)?;

    let Some((payload, label)) = recognize(value, span) else {
        return Ok(None);
    };

    let syntax = delimited_syntax(input, start..end, end + 1, budget)?;

    Ok(Some(InlineMatch {
        end: end + 1,
        action: InlineAction::Node {
            syntax,
            payload,
            children: vec![label],
            inhibit_brackets: true,
        },
    }))
}
