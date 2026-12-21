use crate::{
    Children, Node, NodeId, NodeInput, ValidationError, ValidationLimits, ValidationStats,
    flat::Tree, validation::validate,
};

/// An immutable owner carrying validation across parser, codec, and consumer
/// boundaries.
///
/// ```compile_fail
/// let mut document = markdown_ast::DocumentBuilder::new("").finish().unwrap();
/// document.source.push('x');
/// ```
#[derive(Debug, Clone, PartialEq)]
pub struct Document {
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

        Ok(Self {
            source,
            tree: Tree::build(roots, stats.nodes, stats.depth),
            stats,
        })
    }

    pub fn source(&self) -> &str {
        &self.source
    }

    pub fn children(&self) -> Children<'_> {
        self.tree.roots()
    }

    pub fn first_child(&self) -> Option<Node<'_>> {
        self.nodes().next()
    }

    pub fn node(&self, id: NodeId) -> Option<Node<'_>> {
        self.tree.get(id)
    }

    pub fn nodes(&self) -> impl ExactSizeIterator<Item = Node<'_>> {
        self.tree.nodes()
    }

    /// Test document identity independently of a node's local preorder index.
    pub fn contains(&self, node: Node<'_>) -> bool {
        node.belongs_to(&self.tree)
    }

    pub fn stats(&self) -> ValidationStats {
        self.stats
    }

    pub fn node_count(&self) -> usize {
        self.stats.nodes
    }

    pub fn check_limits(&self, limits: ValidationLimits) -> Result<(), ValidationError> {
        self.stats.check(limits)
    }
}
