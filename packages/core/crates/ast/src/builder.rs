use crate::{AnyPayload, NodeData, NodeRole, Span};
use crate::{Document, ValidationError, ValidationLimits};

/// A subtree supplied to a builder or a payload validator.
#[derive(Debug, Clone, PartialEq)]
pub struct NodeInput {
    pub(crate) span: Span,
    pub(crate) payload: AnyPayload,
    pub(crate) children: Vec<NodeInput>,
}

impl NodeInput {
    pub fn new(span: Span, data: impl Into<AnyPayload>, children: Vec<NodeInput>) -> Self {
        Self {
            span,
            payload: data.into(),
            children,
        }
    }

    pub fn leaf(span: Span, data: impl Into<AnyPayload>) -> Self {
        Self::new(span, data, vec![])
    }

    pub fn payload<T: NodeData>(&self) -> Option<&T> {
        self.payload.downcast_ref()
    }

    pub fn span(&self) -> Span {
        self.span
    }

    pub fn children(&self) -> &[Self] {
        &self.children
    }

    pub fn payload_type_id(&self) -> std::any::TypeId {
        self.payload.payload_type_id()
    }

    pub fn payload_type_name(&self) -> &'static str {
        self.payload.payload_type_name()
    }

    pub fn role(&self) -> NodeRole {
        self.payload.role()
    }

    pub fn payload_bytes(&self) -> usize {
        self.payload.payload_bytes()
    }

    /// Check the payload and its immediate children. The document builder checks placement.
    pub fn validate(&self) -> Result<(), crate::PayloadError> {
        self.payload.validate(&self.children)
    }
}

/// Collects roots in source order and validates the complete tree on finish.
#[derive(Debug)]
pub struct DocumentBuilder {
    source: String,
    roots: Vec<NodeInput>,
}

impl DocumentBuilder {
    pub fn new(source: impl Into<String>) -> Self {
        Self::from_nodes(source.into(), vec![])
    }

    pub fn from_nodes(source: String, roots: Vec<NodeInput>) -> Self {
        Self { source, roots }
    }

    pub fn push(&mut self, root: NodeInput) {
        self.roots.push(root);
    }

    pub fn finish(self) -> Result<Document, ValidationError> {
        self.finish_with_limits(ValidationLimits::default())
    }

    pub fn finish_with_limits(self, limits: ValidationLimits) -> Result<Document, ValidationError> {
        Document::build(self.source, self.roots, limits)
    }
}
