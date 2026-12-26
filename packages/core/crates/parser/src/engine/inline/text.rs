use super::{
    apply::children_budget,
    rules::TextRule,
    scan::TextInput,
    token::{Token, TokenKind},
};

use crate::{
    ParseError,
    engine::{Budget, CompiledRules, ParsePhase, source::SourceView},
};

pub(super) fn process(
    tokens: Vec<Token>,
    source: &SourceView,
    rules: &CompiledRules,
    budget: &mut Budget,
) -> Result<Vec<Token>, ParseError> {
    let mut joined = join_text_tokens(tokens);

    for entry in rules.text_rules() {
        joined = process_rule(joined, source, entry, budget)?;
    }

    Ok(joined)
}

fn join_text_tokens(tokens: Vec<Token>) -> Vec<Token> {
    let mut joined = vec![];

    for mut token in tokens {
        if let TokenKind::Marker(value) = token.kind {
            token.kind = TokenKind::Literal(value);
        }

        if matches!(token.kind, TokenKind::Empty) {
            continue;
        }

        if let TokenKind::Literal(value) = &token.kind
            && let Some(Token {
                end,
                kind: TokenKind::Literal(previous),
                ..
            }) = joined.last_mut()
            && *end == token.start
        {
            previous.push_str(value);
            *end = token.end;
            continue;
        }

        joined.push(token);
    }

    joined
}

fn process_rule(
    tokens: Vec<Token>,
    source: &SourceView,
    entry: &TextRule,
    budget: &mut Budget,
) -> Result<Vec<Token>, ParseError> {
    let mut result = vec![];
    let mut after_decoded_text = false;

    for token in tokens {
        let TokenKind::Literal(ref value) = token.kind else {
            after_decoded_text = matches!(token.kind, TokenKind::DecodedText(_));
            result.push(token);
            continue;
        };

        budget.spend(value.len())?;

        let input = TextInput {
            source,
            range: source.range(token.start..token.end)?,
            after_decoded_text,
        };

        let position = source.source_offset(input.range.start)?.get();

        let matches = entry
            .parse(&input, budget)
            .map_err(|error| error.at_rule(ParsePhase::Text, entry.name(), position))?;

        if matches.is_empty() {
            if token.start < token.end {
                result.push(token);
            }

            after_decoded_text = false;
            continue;
        }

        let mut begin = token.start;

        for found in matches {
            let start = found.start.get();
            let end = found.end.get();
            if start < begin
                || start >= end
                || end > token.end
                || !source.text().is_char_boundary(start)
                || !source.text().is_char_boundary(end)
            {
                return Err(ParseError::invalid_rule(
                    ParsePhase::Text,
                    entry.name(),
                    position,
                    format!(
                        "text match {}..{} must follow {begin}, stay within {}, and use UTF-8 boundaries",
                        start, end, token.end
                    ),
                ));
            }

            if start > begin {
                budget.token()?;

                result.push(Token {
                    start: begin,
                    end: start,
                    kind: TokenKind::Literal(source.text()[begin..start].into()),
                });
            }

            budget.token()?;
            children_budget(&found.children, budget)?;

            result.push(Token {
                start,
                end,
                kind: TokenKind::Atom(
                    found.payload,
                    crate::engine::syntax::ParsedNodes::from_nodes(
                        found.children,
                        source.captures_syntax(),
                        budget,
                    )?,
                    None,
                ),
            });

            begin = end;
        }

        if begin < token.end {
            result.push(Token {
                start: begin,
                end: token.end,
                kind: TokenKind::Literal(source.text()[begin..token.end].into()),
            });
        }

        after_decoded_text = false;
    }

    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unmatched_text_drops_zero_width_tokens() {
        let source = SourceView::new("a");
        let mut budget = Budget::new(Default::default());
        let rule = TextRule::new(|_, _| Ok(vec![]));

        let tokens = vec![
            Token {
                start: 0,
                end: 1,
                kind: TokenKind::Literal("a".into()),
            },
            Token {
                start: 1,
                end: 1,
                kind: TokenKind::Literal(String::new()),
            },
        ];

        let result = process_rule(tokens, &source, &rule, &mut budget).unwrap();
        assert!(matches!(
            result.as_slice(),
            [Token {
                start: 0,
                end: 1,
                kind: TokenKind::Literal(value),
            }] if value == "a"
        ));
    }
}
