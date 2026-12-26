mod draft;
mod input;
mod lines;
mod prefix;
mod rule;
mod scan;
mod start;

use super::{Grammar, ParseError, ParseState, source::SourceView};
pub use draft::{DraftContent, DraftNode, ResolvedBlock, ResolvedContent};
pub use lines::{LineIndex, Lines};
pub use prefix::LinePrefix;
pub use rule::{BlockDefinition, BlockRule};
pub use scan::ChildBlocks;
pub(super) use scan::parse;
pub use start::{BlockStart, CompletedBlock, Following};

/// Syntax-owned behavior between accepted blocks. State is local to each
/// block sequence, so nested containers cannot affect siblings.
pub trait BlockPolicy: Send + Sync {
    fn after_match(
        &self,
        input: &BlockInput<'_>,
        end: LineIndex,
        metadata: &mut ParseState,
    ) -> Result<LineIndex, ParseError>;
}

pub struct BlockProbe<'a> {
    pub line: &'a str,
    pub next: Option<&'a str>,
    context: &'a dyn std::any::Any,
}

impl BlockProbe<'_> {
    pub fn context<T: 'static>(&self) -> Option<&T> {
        self.context.downcast_ref()
    }
}

#[derive(Clone, Copy)]
pub struct BlockInput<'a> {
    pub source: &'a SourceView,
    pub lines: Lines<'a>,
    pub start: LineIndex,
    first: LineIndex,
    grammar: &'a Grammar,
    depth: usize,
    continuations: &'a [LineIndex],
    prefixes: &'a prefix::PrefixCache,
}

/// Only accepted containers can project child input.
///
/// ```compile_fail
/// use markdown_parser::rules::block::{BlockStart, CompletedBlock};
/// let start = BlockStart::leaf(|body, budget| {
///     body.children(&[], &[], budget)?;
///     Ok(CompletedBlock::ignore(body.lines.end()))
/// });
/// ```
pub struct ContainerInput<'a>(BlockInput<'a>);

impl<'a> std::ops::Deref for ContainerInput<'a> {
    type Target = BlockInput<'a>;

    fn deref(&self) -> &Self::Target {
        &self.0
    }
}

impl BlockInput<'_> {
    /// Query a cooperating rule by its public ID, including after plugin composition.
    pub fn has_rule(&self, id: super::RuleId<BlockDefinition>) -> bool {
        self.grammar.has_block_rule(id)
    }

    /// The source mapping may be shared by sibling containers.
    pub fn is_first_line(&self) -> bool {
        self.start == self.first
    }

    /// Such a line may continue an open leaf, but cannot start another child.
    pub fn is_continuation(&self, line: LineIndex) -> bool {
        self.continuations.binary_search(&line).is_ok()
    }

    pub fn line(&self, index: LineIndex) -> &str {
        self.source[self.lines[index].clone()].trim_end_matches('\n')
    }

    pub fn current(&self) -> &str {
        self.line(self.start)
    }

    pub fn interrupts<T: 'static>(&self, index: LineIndex, context: T) -> bool {
        // A competing rule sees the same lookahead at its start and in its probe.
        let next = index + 1;
        self.interrupts_text(
            self.line(index),
            (next < self.lines.end() && !self.is_continuation(next)).then(|| self.line(next)),
            context,
        )
    }

    pub fn interrupts_text<T: 'static>(&self, line: &str, next: Option<&str>, context: T) -> bool {
        let probe = BlockProbe {
            line,
            next,
            context: &context,
        };

        self.grammar
            .block_rules()
            .iter()
            .any(|rule| rule.can_interrupt(&probe))
    }
}
