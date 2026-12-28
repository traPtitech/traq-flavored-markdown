use crate::engine::{Budget, ParseState, source::SourceView};
use crate::{AnyPayload, NodeData, ParseError, Span};
use std::any::Any;

type AfterChildren = Box<dyn FnOnce(&[ResolvedBlock]) -> AnyPayload>;

pub(super) enum DraftPayload {
    Ready(AnyPayload),
    AfterChildren(AfterChildren),
}

impl DraftPayload {
    pub(super) fn resolve(self, children: &[ResolvedBlock]) -> AnyPayload {
        match self {
            Self::Ready(payload) => payload,
            Self::AfterChildren(finish) => finish(children),
        }
    }
}

/// A block body remains here until all reference definitions have been collected.
/// Draft nodes are never serialized and cannot appear in the public AST.
pub struct DraftNode {
    pub span: Span,
    pub(super) payload: DraftPayload,
    pub(super) content: DraftContent,
    pub syntax: Option<crate::syntax::SourceSyntax>,
}

pub enum DraftContent {
    Leaf,
    Inline(SourceView),
    Nodes(Vec<DraftNode>),
    Blocks(SourceView),
    Parsed(Box<super::ChildBlocks>),
}

impl DraftNode {
    pub(super) fn validate_extent(
        &self,
        parent: Span,
        budget: &mut Budget,
        depth: usize,
        invalid: &impl Fn(String) -> ParseError,
    ) -> Result<(), ParseError> {
        budget.nesting(depth)?;

        let span = self.span;
        if span.start < parent.start || span.start > span.end || span.end > parent.end {
            return Err(invalid(format!(
                "block span {span:?} must stay within {parent:?}"
            )));
        }

        let body = match &self.content {
            DraftContent::Leaf => None,
            DraftContent::Inline(source) | DraftContent::Blocks(source) => {
                source.origin_bounds(0..source.text().len(), budget)?
            }
            // Projected children were validated by their own scan.
            DraftContent::Parsed(children) => children.consumed_origin_bounds,
            DraftContent::Nodes(children) => {
                for child in children {
                    budget.spend(1)?;
                    child.validate_extent(span, budget, depth + 1, invalid)?;
                }

                None
            }
        };

        if let Some(body) = body
            && (body.start < span.start || body.end > span.end)
        {
            return Err(invalid(format!(
                "block body {body:?} must stay within {span:?}"
            )));
        }

        Ok(())
    }

    pub fn new(span: Span, payload: AnyPayload, content: DraftContent) -> Self {
        Self {
            span,
            payload: DraftPayload::Ready(payload),
            content,
            syntax: None,
        }
    }

    #[must_use]
    pub fn with_syntax(mut self, syntax: Option<crate::syntax::SourceSyntax>) -> Self {
        self.syntax = syntax;
        self
    }

    pub fn leaf(span: Span, payload: AnyPayload) -> Self {
        Self::new(span, payload, DraftContent::Leaf)
    }

    pub fn inline(span: Span, payload: AnyPayload, source: SourceView) -> Self {
        Self::new(span, payload, DraftContent::Inline(source))
    }

    pub fn nodes(span: Span, payload: AnyPayload, nodes: Vec<Self>) -> Self {
        Self::new(span, payload, DraftContent::Nodes(nodes))
    }

    /// Finalize a typed parent payload once its child blocks have been resolved.
    ///
    /// ```compile_fail
    /// use markdown_parser::{NodeData, Span, rules::block::DraftNode};
    /// fn rewrite_children<T: NodeData>(span: Span, parent: T, children: Vec<DraftNode>) {
    ///     DraftNode::after_children(span, parent, children, |_, blocks| {
    ///         blocks.reverse();
    ///     });
    /// }
    /// ```
    pub fn after_children<T: NodeData>(
        span: Span,
        mut payload: T,
        children: Vec<Self>,
        update: impl FnOnce(&mut T, &[ResolvedBlock]) + 'static,
    ) -> Self {
        let finalize = move |blocks: &[ResolvedBlock]| {
            update(&mut payload, blocks);
            AnyPayload::new(payload)
        };

        Self {
            span,
            payload: DraftPayload::AfterChildren(Box::new(finalize)),
            content: DraftContent::Nodes(children),
            syntax: None,
        }
    }

    pub fn blocks(span: Span, payload: AnyPayload, source: SourceView) -> Self {
        Self::new(span, payload, DraftContent::Blocks(source))
    }
}

/// Block children are fully resolved before inline rules can observe definitions.
pub struct ResolvedBlock {
    pub(super) span: Span,
    pub(super) payload: AnyPayload,
    pub(super) content: ResolvedContent,
    pub(super) metadata: ParseState,
    pub(super) syntax: Option<crate::syntax::SourceSyntax>,
}

pub(super) enum ResolvedContent {
    Leaf,
    Inline(SourceView),
    Nodes(Vec<ResolvedBlock>),
}

impl ResolvedContent {
    pub(super) fn children(&self) -> &[ResolvedBlock] {
        match self {
            ResolvedContent::Nodes(children) => children,
            _ => &[],
        }
    }
}

impl ResolvedBlock {
    pub fn span(&self) -> Span {
        self.span
    }

    pub fn payload<T: NodeData>(&self) -> Option<&T> {
        self.payload.downcast_ref()
    }

    pub fn metadata<T: Any>(&self) -> Option<&T> {
        self.metadata.get()
    }

    pub fn children(&self) -> &[ResolvedBlock] {
        self.content.children()
    }
}
