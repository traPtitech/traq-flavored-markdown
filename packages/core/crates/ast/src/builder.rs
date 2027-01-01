use crate::{AnyPayload, Document, NodeData, NodeRole, Span, ValidationError, ValidationLimits};

/// A subtree supplied to a builder or a payload validator.
pub struct NodeInput {
    span: Span,
    payload: AnyPayload,
    children: ChildInputs,
    subtree_len: usize,
}

struct ChildInputs(Box<[NodeInput]>);

impl Drop for ChildInputs {
    fn drop(&mut self) {
        if self.0.is_empty() {
            return;
        }

        // An abandoned or rejected input can be much deeper than the document limit.
        let mut pending = std::mem::take(&mut self.0).into_vec();

        while let Some(mut node) = pending.pop() {
            pending.extend(std::mem::take(&mut node.children.0).into_vec());
        }
    }
}

// Inputs can exceed the depth limit until validation finishes.
impl NodeInput {
    fn postorder(&self) -> impl Iterator<Item = &Self> {
        let mut stack = vec![(self, self.children().iter())];

        std::iter::from_fn(move || {
            while let Some((_, children)) = stack.last_mut() {
                match children.next() {
                    Some(child) => stack.push((child, child.children().iter())),
                    None => return stack.pop().map(|(node, _)| node),
                }
            }

            None
        })
    }
}

impl Clone for NodeInput {
    fn clone(&self) -> Self {
        if self.children().is_empty() {
            return Self::leaf(self.span, self.payload.clone());
        }

        let mut completed = Vec::new();

        for node in self.postorder() {
            let children = completed.split_off(completed.len() - node.children().len());
            completed.push(Self::new(node.span, node.payload.clone(), children));
        }

        completed.pop().expect("postorder ends with the root")
    }
}

impl PartialEq for NodeInput {
    fn eq(&self, other: &Self) -> bool {
        self.subtree_len == other.subtree_len
            && self
                .postorder()
                .zip(other.postorder())
                .all(|(left, right)| {
                    left.span == right.span
                        && left.children().len() == right.children().len()
                        && left.payload == right.payload
                })
    }
}

impl std::fmt::Debug for NodeInput {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("NodeInput")
            .field("span", &self.span)
            .field("payload", &self.payload)
            .field("child_count", &self.children().len())
            .field("subtree_len", &self.subtree_len)
            .finish()
    }
}

impl NodeInput {
    pub fn new(span: Span, data: impl Into<AnyPayload>, children: Vec<NodeInput>) -> Self {
        let subtree_len = 1 + children.iter().map(Self::subtree_len).sum::<usize>();

        Self {
            span,
            payload: data.into(),
            children: ChildInputs(children.into_boxed_slice()),
            subtree_len,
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
        &self.children.0
    }

    /// Node count including this input. Child subtrees are immutable once attached.
    pub fn subtree_len(&self) -> usize {
        self.subtree_len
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

    pub(crate) fn validate_at(
        &self,
        parent: Option<&AnyPayload>,
    ) -> Result<(), crate::PayloadError> {
        self.payload.validate_parent(parent)?;
        self.validate()
    }

    pub(crate) fn into_parts(mut self) -> (Span, AnyPayload, Vec<Self>) {
        let children = std::mem::take(&mut self.children.0).into_vec();
        (self.span, self.payload, children)
    }

    /// Check the payload and its immediate children. The document builder checks placement.
    pub fn validate(&self) -> Result<(), crate::PayloadError> {
        self.payload.validate(self.children())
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
