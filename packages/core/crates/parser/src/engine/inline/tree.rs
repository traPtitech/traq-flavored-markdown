use super::token::{Token, TokenKind};

use crate::engine::syntax::{MarkerKind, ParsedNodes};
use crate::{
    ParseError,
    engine::{Budget, plugin::TextFactory, source::SourceView},
};

/// Join strings before creating payloads. Opaque nodes always form a boundary.
pub(super) fn build(
    tokens: Vec<Token>,
    source: &SourceView,
    make_text: &TextFactory,
    budget: &mut Budget,
) -> Result<ParsedNodes, ParseError> {
    let capture = source.captures_syntax();
    let mut stack = vec![];
    let mut children = ParsedNodes::new(capture);
    let mut text: Option<(usize, usize, String)> = None;

    for token in tokens {
        budget.spend(1)?;

        let kind = match token.kind {
            TokenKind::Empty => continue,

            TokenKind::Text(value) | TokenKind::Decoded(value) | TokenKind::Marker(value) => {
                if !value.is_empty() {
                    if let Some((_, end, previous)) = &mut text {
                        previous.push_str(&value);
                        *end = token.end;
                    } else {
                        text = Some((token.start, token.end, value));
                    }
                }

                continue;
            }

            kind => kind,
        };

        flush(&mut text, &mut children, source, make_text, budget)?;

        match kind {
            TokenKind::Atom(kind, nested, syntax) => {
                budget.node()?;

                let syntax = match syntax {
                    Some(syntax) => Some(syntax),
                    None => source.syntax(&[source.range(token.start..token.end)?], &[], budget)?,
                };

                children.push(source.span(token.start, token.end), kind, nested, syntax)?;
            }

            TokenKind::Open(make) => {
                budget.nesting(stack.len() + 1)?;

                stack.push((
                    make,
                    token.start,
                    token.end,
                    std::mem::replace(&mut children, ParsedNodes::new(capture)),
                ));
            }

            TokenKind::Close => {
                budget.node()?;

                let (make, start, open_end, previous) =
                    stack.pop().ok_or(ParseError::InternalError)?;

                let nested = std::mem::replace(&mut children, previous);

                let syntax = source.syntax(
                    &[source.range(open_end..token.start)?],
                    &[
                        (MarkerKind::Open, source.range(start..open_end)?),
                        (MarkerKind::Close, source.range(token.start..token.end)?),
                    ],
                    budget,
                )?;

                children.push(source.span(start, token.end), make(), nested, syntax)?;
            }

            _ => unreachable!("text and empty tokens handled above"),
        }
    }

    flush(&mut text, &mut children, source, make_text, budget)?;

    if !stack.is_empty() {
        return Err(ParseError::InternalError);
    }

    Ok(children)
}

fn flush(
    text: &mut Option<(usize, usize, String)>,
    children: &mut ParsedNodes,
    source: &SourceView,
    make_text: &TextFactory,
    budget: &mut Budget,
) -> Result<(), ParseError> {
    if let Some((start, end, value)) = text.take() {
        budget.node()?;

        children.push(
            source.span(start, end),
            make_text(value),
            ParsedNodes::new(source.captures_syntax()),
            source.syntax(&[source.range(start..end)?], &[], budget)?,
        )?;
    }

    Ok(())
}
