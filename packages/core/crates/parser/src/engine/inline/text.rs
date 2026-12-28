use super::{
    apply::children_budget,
    rules::TextRule,
    token::{Token, TokenKind},
};

use crate::{
    AnyPayload, NodeInput, ParseError,
    engine::{
        Budget, CompiledRules, ParsePhase,
        source::{SourceView, ViewOffset, ViewRange},
        syntax::ParsedNodes,
    },
};

pub struct TextInput<'a> {
    pub source: &'a SourceView,
    pub range: ViewRange,
    pub after_decoded_text: bool,
}

impl TextInput<'_> {
    pub fn text(&self) -> &str {
        &self.source[self.range.clone()]
    }
}

pub struct TextMatch {
    pub start: ViewOffset,
    pub end: ViewOffset,
    pub payload: AnyPayload,
    pub children: Vec<NodeInput>,
}

/// Receives ordered matches for one literal run. The first failure ends the run.
pub struct TextMatches<'a> {
    input: &'a TextInput<'a>,
    rule: Option<&'a str>,
    position: usize,
    cursor: usize,
    tokens: &'a mut Vec<Token>,
    budget: &'a mut Budget,
    failure: Option<ParseError>,
}

impl TextMatches<'_> {
    /// Charge extra work such as lookahead, including rejected candidates.
    pub fn spend(&mut self, work: usize) -> Result<(), ParseError> {
        self.attempt(|output| output.budget.spend(work))
    }

    /// Reserve expanded payload bytes before copying them into a match.
    pub fn reserve_payload(&mut self, bytes: usize) -> Result<(), ParseError> {
        self.attempt(|output| output.budget.reserve_payload(bytes))
    }

    /// Emit a nonempty match in view coordinates, after all preceding matches.
    pub fn emit(&mut self, found: TextMatch) -> Result<(), ParseError> {
        self.attempt(|output| output.push(found))
    }

    fn attempt(
        &mut self,
        action: impl FnOnce(&mut Self) -> Result<(), ParseError>,
    ) -> Result<(), ParseError> {
        if let Some(error) = &self.failure {
            return Err(error.clone());
        }

        action(self).inspect_err(|error| self.failure = Some(error.clone()))
    }

    fn push(&mut self, found: TextMatch) -> Result<(), ParseError> {
        let start = found.start.get();
        let end = found.end.get();
        let source = self.input.source;

        if start < self.cursor
            || start >= end
            || found.end > self.input.range.end
            || !source.text().is_char_boundary(start)
            || !source.text().is_char_boundary(end)
        {
            return Err(ParseError::invalid_rule(
                ParsePhase::Text,
                self.rule,
                self.position,
                format!(
                    "text match {start}..{end} must follow {}, stay within {}, and use UTF-8 boundaries",
                    self.cursor, self.input.range.end
                ),
            ));
        }

        if self.cursor < start {
            self.budget.token()?;
            self.push_literal(start);
        }

        self.budget.token()?;
        children_budget(&found.children, self.budget)?;

        let children =
            ParsedNodes::from_nodes(found.children, source.captures_syntax(), self.budget)?;

        self.tokens.push(Token {
            start,
            end,
            kind: TokenKind::Atom(found.payload, children, None),
        });

        self.cursor = end;

        Ok(())
    }

    fn push_literal(&mut self, end: usize) {
        self.tokens.push(Token {
            start: self.cursor,
            end,
            kind: TokenKind::Literal(self.input.source.text()[self.cursor..end].into()),
        });
    }

    fn finish(mut self, token: Token, parsed: Result<(), ParseError>) -> Result<(), ParseError> {
        self.failure
            .take()
            .map_or(parsed, Err)
            .map_err(|error| error.at_rule(ParsePhase::Text, self.rule, self.position))?;

        // The final literal reuses the original token's budget.
        if self.cursor < token.end {
            if self.cursor == token.start {
                self.tokens.push(token);
            } else {
                self.push_literal(token.end);
            }
        }

        Ok(())
    }
}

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

        let mut matches = TextMatches {
            input: &input,
            rule: entry.name(),
            position: source.source_offset(input.range.start)?.get(),
            cursor: token.start,
            tokens: &mut result,
            budget,
            failure: None,
        };

        let parsed = entry.parse(&input, &mut matches);
        matches.finish(token, parsed)?;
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
        let rule = TextRule::new(|_, _| Ok(()));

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
