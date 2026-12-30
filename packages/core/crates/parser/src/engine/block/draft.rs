use super::ChildBlocks;
use crate::engine::{Budget, ParseState, source::SourceView, syntax::SourceSyntax};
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

/// A rule's proposed block, before the parser commits its definitions.
pub struct DraftNode {
    pub span: Span,
    pub(super) body: DraftBody,
    pub syntax: Option<SourceSyntax>,
}

pub(super) enum DraftBody {
    Leaf(AnyPayload),
    Inline(AnyPayload, SourceView),
    Blocks(AnyPayload, SourceView),
    Projected(AnyPayload, Box<ChildBlocks>),
    Nodes(DraftPayload, DraftChildren),
}

pub(super) struct DraftChildren(Vec<DraftNode>);

impl DraftChildren {
    pub(super) fn into_nodes(mut self) -> Vec<DraftNode> {
        std::mem::take(&mut self.0)
    }
}

impl Drop for DraftChildren {
    fn drop(&mut self) {
        // A rule can build a deeper tree than the parser will accept.
        while let Some(mut child) = self.0.pop() {
            if let DraftBody::Nodes(_, nested) = &mut child.body {
                self.0.append(&mut nested.0);
            }
        }
    }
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

        let body = match &self.body {
            DraftBody::Leaf(_) => None,
            DraftBody::Inline(_, source) | DraftBody::Blocks(_, source) => {
                source.origin_bounds(0..source.text().len(), budget)?
            }
            // Projected children were validated by their own scan.
            DraftBody::Projected(_, children) => children.consumed_origin_bounds,
            DraftBody::Nodes(_, children) => {
                for child in &children.0 {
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

    fn new(span: Span, body: DraftBody) -> Self {
        Self {
            span,
            body,
            syntax: None,
        }
    }

    #[must_use]
    pub fn with_syntax(mut self, syntax: Option<SourceSyntax>) -> Self {
        self.syntax = syntax;
        self
    }

    pub fn leaf(span: Span, payload: AnyPayload) -> Self {
        Self::new(span, DraftBody::Leaf(payload))
    }

    pub fn inline(span: Span, payload: AnyPayload, source: SourceView) -> Self {
        Self::new(span, DraftBody::Inline(payload, source))
    }

    pub fn nodes(span: Span, payload: AnyPayload, nodes: Vec<Self>) -> Self {
        Self::new(
            span,
            DraftBody::Nodes(DraftPayload::Ready(payload), DraftChildren(nodes)),
        )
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

        Self::new(
            span,
            DraftBody::Nodes(
                DraftPayload::AfterChildren(Box::new(finalize)),
                DraftChildren(children),
            ),
        )
    }

    pub fn blocks(span: Span, payload: AnyPayload, source: SourceView) -> Self {
        Self::new(span, DraftBody::Blocks(payload, source))
    }

    /// Retain the child matches and their pending effects until this parent is accepted.
    pub fn projected(span: Span, payload: AnyPayload, children: ChildBlocks) -> Self {
        Self::new(span, DraftBody::Projected(payload, Box::new(children)))
    }
}

/// Block children are fully resolved before inline rules can observe definitions.
pub struct ResolvedBlock {
    pub(super) span: Span,
    pub(super) payload: AnyPayload,
    pub(super) content: ResolvedContent,
    pub(super) syntax: Option<SourceSyntax>,
}

pub(super) enum ResolvedContent {
    Leaf,
    Inline(SourceView),
    Nodes(ResolvedBlocks),
}

pub(super) struct ResolvedBlocks {
    pub nodes: Vec<ResolvedBlock>,
    pub metadata: ParseState,
}

impl ResolvedBlock {
    pub fn span(&self) -> Span {
        self.span
    }

    pub fn payload<T: NodeData>(&self) -> Option<&T> {
        self.payload.downcast_ref()
    }

    pub fn metadata<T: Any>(&self) -> Option<&T> {
        match &self.content {
            ResolvedContent::Nodes(blocks) => blocks.metadata.get(),
            _ => None,
        }
    }

    pub fn children(&self) -> &[ResolvedBlock] {
        match &self.content {
            ResolvedContent::Nodes(blocks) => &blocks.nodes,
            _ => &[],
        }
    }
}
