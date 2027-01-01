use super::token::{Token, TokenKind};
use crate::grammar::TextFactory;
use std::borrow::Cow;

use crate::engine::{
    ParseError,
    output::{Output, ParsedNodes},
    source::SourceView,
};

/// Join strings before creating payloads. Opaque nodes always form a boundary.
pub(super) fn build(
    tokens: impl IntoIterator<Item = Token>,
    source: &SourceView,
    text_factory: &TextFactory,
    output: &mut Output,
) -> Result<ParsedNodes, ParseError> {
    let mut stack = vec![];
    let mut children = ParsedNodes::default();
    let mut text = None;

    for token in tokens {
        output.budget.spend(1)?;

        match token.kind {
            TokenKind::Empty => {}

            TokenKind::Literal | TokenKind::Marker => {
                append_text(
                    &mut text,
                    token.start,
                    token.end,
                    Cow::Borrowed(&source.text()[token.start..token.end]),
                );
            }

            TokenKind::DecodedText(value) => {
                append_text(&mut text, token.start, token.end, Cow::Owned(value));
            }

            TokenKind::Atom(kind, nested, syntax) => {
                flush(&mut text, &mut children, source, text_factory, output)?;

                output.push(
                    &mut children,
                    source.span(token.start, token.end),
                    nested,
                    |budget| {
                        let syntax = match syntax {
                            Some(syntax) => Some(syntax),
                            None => source.content_syntax(token.start..token.end, budget)?,
                        };

                        Ok((kind, syntax))
                    },
                )?;
            }

            TokenKind::Open(make) => {
                flush(&mut text, &mut children, source, text_factory, output)?;

                output.budget.nesting(stack.len() + 1)?;

                stack.push((make, token.start, token.end, std::mem::take(&mut children)));
            }

            TokenKind::Close => {
                flush(&mut text, &mut children, source, text_factory, output)?;

                let (make, start, open_end, previous) =
                    stack.pop().ok_or(ParseError::InternalError)?;

                let nested = std::mem::replace(&mut children, previous);

                output.push(
                    &mut children,
                    source.span(start, token.end),
                    nested,
                    |budget| {
                        let syntax = source.delimited_syntax(
                            start..open_end,
                            token.start..token.end,
                            budget,
                        )?;

                        Ok((make(), syntax))
                    },
                )?;
            }
        }
    }

    flush(&mut text, &mut children, source, text_factory, output)?;

    if !stack.is_empty() {
        return Err(ParseError::InternalError);
    }

    Ok(children)
}

struct PendingText {
    start: usize,
    end: usize,
    value: String,
}

fn append_text(text: &mut Option<PendingText>, start: usize, end: usize, value: Cow<'_, str>) {
    if value.is_empty() {
        return;
    }

    if let Some(previous) = text {
        previous.value.push_str(&value);
        previous.end = end;
    } else {
        *text = Some(PendingText {
            start,
            end,
            value: value.into_owned(),
        });
    }
}

fn flush(
    text: &mut Option<PendingText>,
    children: &mut ParsedNodes,
    source: &SourceView,
    text_factory: &TextFactory,
    output: &mut Output,
) -> Result<(), ParseError> {
    if let Some(PendingText { start, end, value }) = text.take() {
        output.push(
            children,
            source.span(start, end),
            ParsedNodes::default(),
            |budget| {
                Ok((
                    text_factory(value),
                    source.content_syntax(start..end, budget)?,
                ))
            },
        )?;
    }

    Ok(())
}
