use crate::{NodeInput, PayloadError, Span};

/// Shared source and tree limits for parsers, codecs, and AST consumers.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct ValidationLimits {
    pub source_bytes: usize,
    pub payload_bytes: usize,
    pub nodes: usize,
    pub depth: usize,
}

impl Default for ValidationLimits {
    fn default() -> Self {
        Self {
            source_bytes: 65_536,
            payload_bytes: 8 * 1024 * 1024,
            nodes: 16_384,
            depth: 64,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[non_exhaustive]
pub enum ValidationErrorKind {
    SourceBytes,
    PayloadBytes,
    Nodes,
    Depth,
    InvalidSpan,
    InvalidNode,
}

/// A failure with its original location and native payload type. Paths are child
/// indices from the root; an empty path denotes the document.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ValidationError {
    pub kind: ValidationErrorKind,
    pub path: Vec<usize>,
    pub span: Option<Span>,
    pub payload_type: Option<&'static str>,
    pub payload: Option<Box<PayloadError>>,
    pub limit: Option<usize>,
    pub actual: Option<usize>,
}

impl ValidationError {
    fn document(kind: ValidationErrorKind) -> Self {
        Self {
            kind,
            path: vec![],
            span: None,
            payload_type: None,
            payload: None,
            limit: None,
            actual: None,
        }
    }

    fn node(kind: ValidationErrorKind, node: &NodeInput, path: Vec<usize>) -> Self {
        Self {
            kind,
            path,
            span: Some(node.span),
            payload_type: Some(node.payload_type_name()),
            ..Self::document(kind)
        }
    }

    fn exceeded(mut self, limit: usize, actual: Option<usize>) -> Self {
        self.limit = Some(limit);
        self.actual = actual;
        self
    }

    pub fn code(&self) -> &'static str {
        match self.kind {
            ValidationErrorKind::InvalidSpan | ValidationErrorKind::InvalidNode => "invalid_node",
            _ => "resource_limit",
        }
    }

    pub fn resource(&self) -> Option<&'static str> {
        match self.kind {
            ValidationErrorKind::SourceBytes => Some("source_bytes"),
            ValidationErrorKind::PayloadBytes => Some("payload_bytes"),
            ValidationErrorKind::Nodes => Some("nodes"),
            ValidationErrorKind::Depth => Some("depth"),
            _ => None,
        }
    }
}

impl std::fmt::Display for ValidationError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(match self.kind {
            ValidationErrorKind::SourceBytes => "source byte limit",
            ValidationErrorKind::PayloadBytes => "payload byte limit",
            ValidationErrorKind::Nodes => "node limit",
            ValidationErrorKind::Depth => "depth limit",
            ValidationErrorKind::InvalidSpan => "invalid span",
            ValidationErrorKind::InvalidNode => "invalid node shape",
        })?;

        if !self.path.is_empty() {
            write!(f, " at children{:?}", self.path)?;
        }

        Ok(())
    }
}

impl std::error::Error for ValidationError {
    fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
        self.payload.as_deref().map(|error| error as _)
    }
}

/// Facts collected during validation. Tightening limits later does not invoke
/// payload validation or walk the tree again.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct ValidationStats {
    pub source_bytes: usize,
    pub payload_bytes: usize,
    pub nodes: usize,
    pub depth: usize,
}

impl ValidationStats {
    pub(crate) fn check(self, limits: ValidationLimits) -> Result<(), ValidationError> {
        for (actual, limit, kind) in [
            (
                self.source_bytes,
                limits.source_bytes,
                ValidationErrorKind::SourceBytes,
            ),
            (
                self.payload_bytes,
                limits.payload_bytes,
                ValidationErrorKind::PayloadBytes,
            ),
            (self.nodes, limits.nodes, ValidationErrorKind::Nodes),
            (self.depth, limits.depth, ValidationErrorKind::Depth),
        ] {
            if actual > limit {
                return Err(ValidationError::document(kind).exceeded(limit, Some(actual)));
            }
        }

        Ok(())
    }
}

pub(crate) fn validate(
    source: &str,
    roots: &[NodeInput],
    limits: ValidationLimits,
) -> Result<ValidationStats, ValidationError> {
    let mut stats = ValidationStats {
        source_bytes: source.len(),
        ..ValidationStats::default()
    };

    stats.check(limits)?;

    let root = Span {
        start: 0,
        end: source.len(),
    };

    // One frame per depth. Charge child count before visiting or allocating.
    let mut scheduled = roots.len();
    if scheduled > limits.nodes {
        return Err(ValidationError::document(ValidationErrorKind::Nodes)
            .exceeded(limits.nodes, Some(scheduled)));
    }

    let mut stack = vec![(roots, None::<&NodeInput>, 0usize)];
    let mut path = vec![];

    while let Some((children, parent, index)) = stack.last_mut() {
        if *index == children.len() {
            stack.pop();
            path.pop();
            continue;
        }

        let node = &children[*index];
        let parent_span = parent.map_or(root, NodeInput::span);

        let previous_end = if *index == 0 {
            parent_span.start
        } else {
            children[*index - 1].span.end
        };

        path.push(*index);
        *index += 1;
        let failure = |kind| ValidationError::node(kind, node, path.clone());

        if path.len() > limits.depth {
            return Err(
                failure(ValidationErrorKind::Depth).exceeded(limits.depth, Some(path.len()))
            );
        }

        if !node
            .span
            .is_valid_child_of(parent_span, previous_end, source)
        {
            return Err(failure(ValidationErrorKind::InvalidSpan));
        }

        let total = stats.payload_bytes.checked_add(node.payload_bytes());
        stats.payload_bytes = total
            .filter(|bytes| *bytes <= limits.payload_bytes)
            .ok_or_else(|| {
                failure(ValidationErrorKind::PayloadBytes).exceeded(limits.payload_bytes, total)
            })?;

        if let Err(payload) = node
            .payload
            .validate_parent(*parent)
            .and_then(|()| node.validate())
        {
            let mut error = failure(ValidationErrorKind::InvalidNode);
            error.payload = Some(Box::new(payload));

            return Err(error);
        }

        if node.children().len() > limits.nodes - scheduled {
            return Err(failure(ValidationErrorKind::Nodes)
                .exceeded(limits.nodes, scheduled.checked_add(node.children().len())));
        }

        scheduled += node.children().len();
        stats.nodes += 1;
        stats.depth = stats.depth.max(path.len());

        if node.children().is_empty() {
            path.pop();
        } else {
            stack.push((node.children(), Some(node), 0));
        }
    }

    Ok(stats)
}
