use super::{InlineInput, InlineMatch, TextInput, TextMatch};
use crate::engine::{Budget, ParseError, Rule};
use std::sync::Arc;

type ParseRule =
    dyn Fn(&InlineInput<'_>, &mut Budget) -> Result<Option<InlineMatch>, ParseError> + Send + Sync;

#[derive(Clone)]
pub struct InlineDefinition {
    markers: &'static [u8],
    parse: Arc<ParseRule>,
}

pub type InlineRule = Rule<InlineDefinition>;

impl InlineRule {
    pub fn new<F>(markers: &'static [u8], parse: F) -> Self
    where
        F: Fn(&InlineInput<'_>, &mut Budget) -> Result<Option<InlineMatch>, ParseError>
            + Send
            + Sync
            + 'static,
    {
        Self::from(InlineDefinition {
            markers,
            parse: Arc::new(parse),
        })
    }

    pub(in crate::engine) fn markers(&self) -> &'static [u8] {
        self.implementation().markers
    }

    pub(super) fn parse(
        &self,
        input: &InlineInput<'_>,
        budget: &mut Budget,
    ) -> Result<Option<InlineMatch>, ParseError> {
        (self.implementation().parse)(input, budget)
    }
}

type TextParser =
    dyn Fn(&TextInput<'_>, &mut Budget) -> Result<Vec<TextMatch>, ParseError> + Send + Sync;

#[derive(Clone)]
pub struct TextDefinition {
    parse: Arc<TextParser>,
}

pub type TextRule = Rule<TextDefinition>;

impl TextRule {
    pub fn new<F>(parse: F) -> Self
    where
        F: Fn(&TextInput<'_>, &mut Budget) -> Result<Vec<TextMatch>, ParseError>
            + Send
            + Sync
            + 'static,
    {
        Self::from(TextDefinition {
            parse: Arc::new(parse),
        })
    }

    pub(super) fn parse(
        &self,
        input: &TextInput<'_>,
        budget: &mut Budget,
    ) -> Result<Vec<TextMatch>, ParseError> {
        (self.implementation().parse)(input, budget)
    }
}
