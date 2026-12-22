use crate::{
    Children, Node, NodeId, NodeInput, ValidationError, ValidationLimits, ValidationStats,
    flat::Tree, validation::validate,
};
use std::sync::Arc;

/// An immutable owner carrying validation across parser, codec, and consumer
/// boundaries. Clones share a snapshot, including its node identities.
///
/// ```compile_fail
/// let mut document = markdown_ast::DocumentBuilder::new("").finish().unwrap();
/// document.source.push('x');
/// ```
#[derive(Debug, Clone, PartialEq)]
pub struct Document {
    snapshot: Arc<Snapshot>,
}

#[derive(Debug, PartialEq)]
struct Snapshot {
    source: String,
    tree: Tree,
    stats: ValidationStats,
}

impl Document {
    pub(crate) fn build(
        source: String,
        roots: Vec<NodeInput>,
        limits: ValidationLimits,
    ) -> Result<Self, ValidationError> {
        let stats = validate(&source, &roots, limits)?;

        let snapshot = Snapshot {
            source,
            tree: Tree::build(roots, stats.nodes, stats.depth),
            stats,
        };

        Ok(Self {
            snapshot: Arc::new(snapshot),
        })
    }

    pub fn source(&self) -> &str {
        &self.snapshot.source
    }

    pub fn children(&self) -> Children<'_> {
        self.snapshot.tree.roots()
    }

    pub fn first_child(&self) -> Option<Node<'_>> {
        self.nodes().next()
    }

    pub fn node(&self, id: NodeId) -> Option<Node<'_>> {
        self.snapshot.tree.get(id)
    }

    pub fn nodes(&self) -> impl ExactSizeIterator<Item = Node<'_>> {
        self.snapshot.tree.nodes()
    }

    /// Test document identity independently of a node's local preorder index.
    pub fn contains(&self, node: Node<'_>) -> bool {
        node.belongs_to(&self.snapshot.tree)
    }

    pub fn stats(&self) -> ValidationStats {
        self.snapshot.stats
    }

    pub fn node_count(&self) -> usize {
        self.stats().nodes
    }

    pub fn check_limits(&self, limits: ValidationLimits) -> Result<(), ValidationError> {
        self.stats().check(limits)
    }
}
