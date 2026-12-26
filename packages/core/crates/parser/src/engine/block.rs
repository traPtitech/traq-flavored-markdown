mod input;
mod prefix;
pub use prefix::LinePrefix;
mod lines;
pub use lines::{LineIndex, Lines};
mod rule;
pub use rule::{BlockDefinition, BlockRule};
mod draft;
mod scan;

use super::{Budget, Grammar, ParseError, ParseState, source::SourceView};
pub use draft::{DraftContent, DraftNode, ResolvedBlock, ResolvedContent};
pub use scan::ChildBlocks;
pub(super) use scan::parse;

type Commit = Box<dyn FnOnce(&mut ParseState, &mut Budget) -> Result<(), ParseError>>;
type Finish = Box<dyn FnOnce(&BlockInput<'_>, &mut Budget) -> Result<BlockMatch, ParseError>>;

enum BlockEnd {
    Complete(LineIndex),
    Leaf(Finish),
    Container(Finish),
}

pub struct BlockMatch {
    end: BlockEnd,
    node: Option<DraftNode>,
    commits: Vec<Commit>,
    pub following: Following,
    detached_markers: Vec<crate::syntax::SyntaxMarker>,
}

impl BlockMatch {
    pub fn node(end: LineIndex, node: DraftNode) -> Self {
        Self {
            end: BlockEnd::Complete(end),
            node: Some(node),
            commits: vec![],
            following: Following::Policy,
            detached_markers: vec![],
        }
    }

    pub fn ignore(end: LineIndex) -> Self {
        Self {
            end: BlockEnd::Complete(end),
            node: None,
            commits: vec![],
            following: Following::Preserve,
            detached_markers: vec![],
        }
    }

    /// Continue an accepted leaf across lines with an omitted container prefix.
    pub fn leaf(
        finish: impl FnOnce(&BlockInput<'_>, &mut Budget) -> Result<BlockMatch, ParseError> + 'static,
    ) -> Self {
        Self::open(BlockEnd::Leaf(Box::new(finish)))
    }

    /// Project body lines and delegate their continuation decisions to the children.
    pub fn container(
        finish: impl FnOnce(&BlockInput<'_>, &mut Budget) -> Result<BlockMatch, ParseError> + 'static,
    ) -> Self {
        Self::open(BlockEnd::Container(Box::new(finish)))
    }

    fn open(end: BlockEnd) -> Self {
        Self {
            end,
            node: None,
            following: Following::Policy,
            commits: vec![],
            detached_markers: vec![],
        }
    }

    #[must_use]
    pub fn with_detached_markers(mut self, markers: Vec<crate::syntax::SyntaxMarker>) -> Self {
        self.detached_markers = markers;
        self
    }

    /// Runs after the parser accepts this match, before resolving its block children.
    #[must_use]
    pub fn on_accept(
        mut self,
        commit: impl FnOnce(&mut ParseState, &mut Budget) -> Result<(), ParseError> + 'static,
    ) -> Self {
        self.commits.push(Box::new(commit));
        self
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Following {
    Policy,
    Preserve,
}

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
    container: bool,
    prefixes: &'a prefix::PrefixCache,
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
