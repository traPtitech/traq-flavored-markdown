use super::{
    ParsePhase,
    block::BlockRule,
    inline::{InlineRule, TextRule},
};

/// A rule in a plugin or grammar that groups multiple parsing phases.
#[derive(Clone)]
pub enum SyntaxRule {
    Inline(InlineRule),
    Block(BlockRule),
    Text(TextRule),
}

impl From<InlineRule> for SyntaxRule {
    fn from(rule: InlineRule) -> Self {
        Self::Inline(rule)
    }
}

impl From<BlockRule> for SyntaxRule {
    fn from(rule: BlockRule) -> Self {
        Self::Block(rule)
    }
}

impl From<TextRule> for SyntaxRule {
    fn from(rule: TextRule) -> Self {
        Self::Text(rule)
    }
}

impl From<&InlineRule> for SyntaxRule {
    fn from(rule: &InlineRule) -> Self {
        Self::Inline(rule.clone())
    }
}

impl From<&BlockRule> for SyntaxRule {
    fn from(rule: &BlockRule) -> Self {
        Self::Block(rule.clone())
    }
}

impl From<&TextRule> for SyntaxRule {
    fn from(rule: &TextRule) -> Self {
        Self::Text(rule.clone())
    }
}

impl SyntaxRule {
    /// The plugin and rule components of the public ID within this rule's phase.
    pub fn key(&self) -> Option<(&'static str, &'static str)> {
        match self {
            Self::Inline(rule) => rule.id().map(|id| id.key()),
            Self::Block(rule) => rule.id().map(|id| id.key()),
            Self::Text(rule) => rule.id().map(|id| id.key()),
        }
    }

    pub fn name(&self) -> Option<&str> {
        match self {
            Self::Inline(rule) => rule.name(),
            Self::Block(rule) => rule.name(),
            Self::Text(rule) => rule.name(),
        }
    }

    pub fn phase(&self) -> ParsePhase {
        match self {
            Self::Inline(_) => ParsePhase::Inline,
            Self::Block(_) => ParsePhase::Block,
            Self::Text(_) => ParsePhase::Text,
        }
    }

    pub fn same(&self, other: &Self) -> bool {
        match (self, other) {
            (Self::Inline(a), Self::Inline(b)) => a.same(b),
            (Self::Block(a), Self::Block(b)) => a.same(b),
            (Self::Text(a), Self::Text(b)) => a.same(b),
            _ => false,
        }
    }

    pub(super) fn description(&self) -> String {
        self.name().unwrap_or("<anonymous rule>").into()
    }
}
