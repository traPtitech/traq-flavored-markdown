mod draft;
mod input;
mod lines;
mod prefix;
mod probe;
mod rule;
mod scan;
mod start;

use super::{CompiledRules, ParseError, ParseState, source::SourceView};
pub use draft::{DraftNode, ResolvedBlock};
pub use lines::{LineIndex, Lines};
pub use prefix::LinePrefix;
pub use probe::BlockProbe;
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

#[derive(Clone, Copy)]
pub struct BlockInput<'a> {
    pub source: &'a SourceView,
    pub lines: Lines<'a>,
    pub start: LineIndex,
    first: LineIndex,
    rules: &'a CompiledRules,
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
