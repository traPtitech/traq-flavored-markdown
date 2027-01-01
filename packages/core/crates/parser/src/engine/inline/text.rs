use super::{
    rules::TextRule,
    token::{Token, TokenKind},
};

use crate::{
    AnyPayload, NodeInput, ParseError,
    engine::{
        CompiledRules, ParsePhase,
        output::Output,
        source::{SourceView, ViewOffset, ViewRange},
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
    output: &'a mut Output,
    failure: Option<ParseError>,
}

impl TextMatches<'_> {
    /// Charge extra work such as lookahead, including rejected candidates.
    pub fn spend(&mut self, work: usize) -> Result<(), ParseError> {
        self.attempt(|matches| matches.output.budget.spend(work))
    }

    /// Reserve expanded payload bytes before copying them into a match.
    pub fn reserve_payload(&mut self, bytes: usize) -> Result<(), ParseError> {
        self.attempt(|matches| matches.output.budget.reserve_payload(bytes))
    }

    /// Emit a nonempty match in view coordinates, after all preceding matches.
    pub fn emit(&mut self, found: TextMatch) -> Result<(), ParseError> {
        self.attempt(|matches| matches.push(found))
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
            self.output.budget.token()?;
            self.push_literal(start);
        }

        self.output.budget.token()?;

        let children = self.output.supplied(found.children)?;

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
            kind: TokenKind::Literal,
        });
    }

    fn finish(mut self, parsed: Result<(), ParseError>) -> Result<(), ParseError> {
        self.failure
            .take()
            .map_or(parsed, Err)
            .map_err(|error| error.at_rule(ParsePhase::Text, self.rule, self.position))?;

        // The final literal reuses the original token's budget.
        let end = self.input.range.end.get();
        if self.cursor < end {
            self.push_literal(end);
        }

        Ok(())
    }
}

pub(super) fn process(
    tokens: Vec<Token>,
    source: &SourceView,
    rules: &CompiledRules,
    output: &mut Output,
) -> Result<Vec<Token>, ParseError> {
    let mut joined = join_text_tokens(tokens);
    let mut result = Vec::new();

    for entry in rules.text_rules() {
        process_rule(joined.drain(..), source, entry, output, &mut result)?;
        std::mem::swap(&mut joined, &mut result);
    }

    Ok(joined)
}

fn join_text_tokens(mut tokens: Vec<Token>) -> Vec<Token> {
    tokens.retain_mut(|token| {
        if matches!(token.kind, TokenKind::Marker) {
            token.kind = TokenKind::Literal;
        }

        !matches!(token.kind, TokenKind::Empty)
    });

    tokens.dedup_by(|next, previous| {
        if matches!(previous.kind, TokenKind::Literal)
            && matches!(next.kind, TokenKind::Literal)
            && previous.end == next.start
        {
            previous.end = next.end;
            return true;
        }

        false
    });

    tokens
}

fn process_rule(
    tokens: impl IntoIterator<Item = Token>,
    source: &SourceView,
    entry: &TextRule,
    output: &mut Output,
    result: &mut Vec<Token>,
) -> Result<(), ParseError> {
    let mut after_decoded_text = false;

    for token in tokens {
        let TokenKind::Literal = token.kind else {
            after_decoded_text = matches!(token.kind, TokenKind::DecodedText(_));
            result.push(token);
            continue;
        };

        output.budget.spend(token.end - token.start)?;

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
            tokens: result,
            output,
            failure: None,
        };

        let parsed = entry.parse(&input, &mut matches);
        matches.finish(parsed)?;
        after_decoded_text = false;
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unmatched_text_drops_zero_width_tokens() {
        let source = SourceView::new("a");
        let mut output = Output::new(
            Default::default(),
            crate::engine::output::SyntaxCapture::Disabled,
        );
        let rule = TextRule::new(|_, _| Ok(()));

        let tokens = vec![
            Token {
                start: 0,
                end: 1,
                kind: TokenKind::Literal,
            },
            Token {
                start: 1,
                end: 1,
                kind: TokenKind::Literal,
            },
        ];

        let mut result = vec![];
        process_rule(tokens, &source, &rule, &mut output, &mut result).unwrap();
        assert!(matches!(
            result.as_slice(),
            [Token {
                start: 0,
                end: 1,
                kind: TokenKind::Literal,
            }]
        ));
    }
}
