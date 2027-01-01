use crate::{
    AnyPayload, NodeData, NodeInput, NodeRole, Span, ValidationError, ValidationLimits,
    ValidationStats, validation::Validator,
};
use std::num::NonZeroUsize;

/// A preorder position local to a single immutable document.
#[derive(Clone, Copy, PartialEq, Eq, Hash)]
pub struct NodeId(NonZeroUsize);

impl std::fmt::Debug for NodeId {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_tuple("NodeId").field(&self.index()).finish()
    }
}

impl NodeId {
    // Keep optional parent IDs one word wide while exposing zero-based positions.
    fn new(index: usize) -> Self {
        Self(NonZeroUsize::new(index + 1).expect("vector index fits in usize"))
    }

    pub fn index(self) -> usize {
        self.0.get() - 1
    }
}

#[derive(Debug, Clone, PartialEq)]
struct Record {
    parent: Option<NodeId>,
    sibling_index: usize,
    end: usize,
    span: Span,
}

#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Tree {
    records: Vec<Record>,
    payloads: Vec<AnyPayload>,
}

struct Siblings {
    parent: Option<NodeId>,
    previous_end: usize,
    nodes: std::iter::Enumerate<std::vec::IntoIter<NodeInput>>,
}

impl Tree {
    pub(crate) fn build(
        source: &str,
        roots: Vec<NodeInput>,
        limits: ValidationLimits,
    ) -> Result<(Self, ValidationStats), ValidationError> {
        let mut validator = Validator::new(source, roots.len(), limits)?;
        let count = roots.iter().map(NodeInput::subtree_len).sum::<usize>();
        // Preserve the offending node's path for oversized input without reserving the full tree.
        let capacity = if count <= limits.nodes {
            count
        } else {
            roots.len()
        };

        let mut tree = Self {
            records: Vec::with_capacity(capacity),
            payloads: Vec::with_capacity(capacity),
        };
        let mut stack = vec![Siblings {
            parent: None,
            previous_end: 0,
            nodes: roots.into_iter().enumerate(),
        }];

        while let Some(siblings) = stack.last_mut() {
            let Some((index, node)) = siblings.nodes.next() else {
                stack.pop();
                continue;
            };

            let parent = siblings.parent;
            let previous_end = siblings.previous_end;
            siblings.previous_end = node.span().end;
            validator.check(
                &node,
                parent.map(|id| Node { tree: &tree, id }),
                previous_end,
                stack.len(),
                index,
            )?;

            let position = tree.records.len();
            let end = position + node.subtree_len();
            let (span, payload, children) = node.into_parts();

            tree.records.push(Record {
                parent,
                sibling_index: index,
                end,
                span,
            });

            tree.payloads.push(payload);

            if !children.is_empty() {
                stack.push(Siblings {
                    parent: Some(NodeId::new(position)),
                    previous_end: span.start,
                    nodes: children.into_iter().enumerate(),
                });
            }
        }

        let stats = validator.finish();
        debug_assert_eq!(tree.records.len(), stats.nodes);
        Ok((tree, stats))
    }

    pub(crate) fn nodes(&self) -> impl ExactSizeIterator<Item = Node<'_>> {
        (0..self.records.len()).map(|i| Node {
            tree: self,
            id: NodeId::new(i),
        })
    }

    pub(crate) fn roots(&self) -> Children<'_> {
        Children(self.get(NodeId::new(0)))
    }

    pub(crate) fn get(&self, id: NodeId) -> Option<Node<'_>> {
        self.records.get(id.index())?;

        Some(Node { tree: self, id })
    }
}

#[derive(Clone, Copy)]
pub struct Node<'a> {
    tree: &'a Tree,
    id: NodeId,
}

impl std::fmt::Debug for Node<'_> {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Node")
            .field("id", &self.id)
            .field("span", &self.span())
            .field("payload", self.data())
            .field("subtree_end", &self.subtree_end())
            .finish()
    }
}

impl<'a> Node<'a> {
    pub(crate) fn belongs_to(self, tree: &Tree) -> bool {
        std::ptr::eq(self.tree, tree)
    }

    pub fn id(self) -> NodeId {
        self.id
    }

    fn record(self) -> &'a Record {
        &self.tree.records[self.id.index()]
    }

    pub fn span(self) -> Span {
        self.record().span
    }

    pub fn data(self) -> &'a AnyPayload {
        &self.tree.payloads[self.id.index()]
    }

    pub fn payload<T: NodeData>(self) -> Option<&'a T> {
        self.data().downcast_ref()
    }

    pub fn parent(self) -> Option<Self> {
        self.record().parent.map(|id| Self { id, ..self })
    }

    pub fn next_sibling(self) -> Option<Self> {
        let next = self.tree.get(NodeId::new(self.record().end))?;
        (next.record().parent == self.record().parent).then_some(next)
    }

    pub fn first_child(self) -> Option<Self> {
        self.descendants().next()
    }

    pub fn children(self) -> Children<'a> {
        Children(self.first_child())
    }

    /// Child indices from the document root, computed only for diagnostics.
    pub fn path(self) -> Vec<usize> {
        let mut path = Vec::new();

        for node in std::iter::once(self).chain(self.ancestors()) {
            path.push(node.sibling_index());
        }

        path.reverse();
        path
    }

    /// Zero-based position among children of the same parent or among document roots.
    pub fn sibling_index(self) -> usize {
        self.record().sibling_index
    }

    pub fn subtree_end(self) -> usize {
        self.record().end
    }

    pub fn role(self) -> NodeRole {
        self.data().role()
    }

    pub fn payload_type_id(self) -> std::any::TypeId {
        self.data().payload_type_id()
    }

    pub fn payload_type_name(self) -> &'static str {
        self.data().payload_type_name()
    }

    pub fn descendants(self) -> impl ExactSizeIterator<Item = Self> {
        (self.id.index() + 1..self.record().end).map(move |i| Self {
            id: NodeId::new(i),
            ..self
        })
    }

    pub fn ancestors(self) -> impl Iterator<Item = Self> {
        std::iter::successors(self.parent(), |node| node.parent())
    }
}

#[derive(Clone, Copy, Debug)]
pub struct Children<'a>(Option<Node<'a>>);

impl Children<'_> {
    pub fn is_empty(&self) -> bool {
        self.0.is_none()
    }
}

impl<'a> Iterator for Children<'a> {
    type Item = Node<'a>;

    fn next(&mut self) -> Option<Self::Item> {
        let node = self.0?;
        self.0 = node.next_sibling();
        Some(node)
    }
}
