use super::{BlockInput, ContainerInput, DraftNode, LineIndex};
use crate::engine::{Budget, ParseError, ParseState, syntax::SyntaxMarker};

type Commit = Box<dyn FnOnce(&mut ParseState, &mut Budget) -> Result<(), ParseError>>;
type FinishLeaf =
    Box<dyn FnOnce(&BlockInput<'_>, &mut Budget) -> Result<CompletedBlock, ParseError>>;
type FinishContainer =
    Box<dyn FnOnce(&ContainerInput<'_>, &mut Budget) -> Result<CompletedBlock, ParseError>>;

/// An accepted rule either completes immediately or requests one continuation.
pub enum BlockStart {
    Complete(CompletedBlock),
    Leaf(FinishLeaf),
    Container(FinishContainer),
}

impl BlockStart {
    pub fn node(end: LineIndex, node: DraftNode) -> Self {
        Self::Complete(CompletedBlock::node(end, node))
    }

    pub fn ignore(end: LineIndex) -> Self {
        Self::Complete(CompletedBlock::ignore(end))
    }

    /// Continue a leaf across lines with an omitted container prefix.
    ///
    /// ```compile_fail
    /// use markdown_parser::rules::block::BlockStart;
    /// let start = BlockStart::leaf(|body, _| Ok(BlockStart::ignore(body.lines.end())));
    /// ```
    pub fn leaf(
        finish: impl FnOnce(&BlockInput<'_>, &mut Budget) -> Result<CompletedBlock, ParseError>
        + 'static,
    ) -> Self {
        Self::Leaf(Box::new(finish))
    }

    /// Project body lines and let the children determine the extent of the block.
    pub fn container(
        finish: impl FnOnce(&ContainerInput<'_>, &mut Budget) -> Result<CompletedBlock, ParseError>
        + 'static,
    ) -> Self {
        Self::Container(Box::new(finish))
    }
}

/// Effects belong to a completed block and run only after its extent has been validated.
pub struct CompletedBlock {
    pub(super) end: LineIndex,
    pub(super) node: Option<DraftNode>,
    pub(super) commits: Vec<Commit>,
    pub following: Following,
    pub(super) detached_markers: Vec<SyntaxMarker>,
}

impl CompletedBlock {
    pub fn node(end: LineIndex, node: DraftNode) -> Self {
        Self {
            end,
            node: Some(node),
            commits: vec![],
            following: Following::Policy,
            detached_markers: vec![],
        }
    }

    pub fn ignore(end: LineIndex) -> Self {
        Self {
            end,
            node: None,
            commits: vec![],
            following: Following::Preserve,
            detached_markers: vec![],
        }
    }

    /// Append markers in source order across all contributions to this block.
    #[must_use]
    pub fn with_detached_markers(mut self, markers: Vec<SyntaxMarker>) -> Self {
        self.detached_markers.extend(markers);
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
