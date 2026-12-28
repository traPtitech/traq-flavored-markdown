use super::{Budget, ParsePhase};
use crate::{AnyPayload, Document, NodeInput, ParseError, Span};

/// Source facts supplied by syntax rules, independent of rendering policy.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MarkerKind {
    Open,
    Close,
    Info,
    Separator,
    Definition,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SyntaxMarker {
    Marker {
        kind: MarkerKind,
        spans: Vec<Span>,
    },
    Prefix {
        spans: Vec<Span>,
        /// Columns removed by a container prefix, measured in the parser view.
        columns: usize,
        /// Prefix spelling, restoring whole tabs while retaining partial tabs as spaces.
        text: String,
    },
}

impl SyntaxMarker {
    pub fn spans(&self) -> &[Span] {
        match self {
            Self::Marker { spans, .. } | Self::Prefix { spans, .. } => spans,
        }
    }

    fn validate(
        &self,
        source: &str,
        phase: ParsePhase,
        budget: &mut Budget,
    ) -> Result<(), ParseError> {
        budget.spend(self.spans().len())?;

        for &span in self.spans() {
            check_span(source, span, phase)?;
        }

        if let Self::Prefix { columns, text, .. } = self {
            // A source tab can expand to four spaces, with a partial tab at the boundary.
            let max_bytes = source.len().saturating_mul(4);
            if *columns > max_bytes.saturating_add(4) || text.len() > max_bytes {
                return Err(ParseError::invalid_rule(
                    phase,
                    None,
                    self.spans().first().map_or(0, |span| span.start),
                    "syntax prefix exceeds source limits",
                ));
            }

            budget.spend(text.len())?;
        }

        Ok(())
    }
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct SourceSyntax {
    pub content: Vec<Span>,
    pub markers: Vec<SyntaxMarker>,
}

/// Position among siblings and children is identical to the accompanying AST.
/// `source: None` means a rule supplied no detailed source facts for this node.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(super) struct NodeSyntax {
    pub source: Option<SourceSyntax>,
    pub children: Vec<NodeSyntax>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(super) struct SyntaxTable {
    nodes: Vec<Option<SourceSyntax>>,
    /// Accepted syntax that creates no AST node, such as reference definitions.
    detached: Vec<SyntaxMarker>,
}

#[derive(Debug, PartialEq)]
pub struct ParsedSyntax {
    pub(super) document: Document,
    pub(super) syntax: SyntaxTable,
}

impl ParsedSyntax {
    pub fn document(&self) -> &Document {
        &self.document
    }

    pub fn into_document(self) -> Document {
        self.document
    }

    /// A foreign node or a rule without source facts has no entry.
    pub fn syntax_for(&self, node: crate::Node<'_>) -> Option<&SourceSyntax> {
        if !self.document.contains(node) {
            return None;
        }

        self.syntax.nodes.get(node.id().index())?.as_ref()
    }

    /// Accepted syntax that creates no AST node, such as reference definitions.
    pub fn detached(&self) -> &[SyntaxMarker] {
        &self.syntax.detached
    }
}

pub(super) enum SyntaxCapture {
    Disabled,
    Enabled(Vec<SyntaxMarker>),
}

impl SyntaxCapture {
    pub(super) fn enabled(&self) -> bool {
        matches!(self, Self::Enabled(_))
    }

    pub(super) fn extend(
        &mut self,
        markers: Vec<SyntaxMarker>,
        budget: &mut Budget,
    ) -> Result<(), ParseError> {
        if let Self::Enabled(detached) = self {
            budget.spend(markers.len())?;
            detached.extend(markers);
        }

        Ok(())
    }
}

pub(super) struct ParsedNodes(ParsedNodesKind);

enum ParsedNodesKind {
    Plain(Vec<NodeInput>),
    Captured(CapturedNodes),
}

#[derive(Default)]
struct CapturedNodes {
    nodes: Vec<NodeInput>,
    syntax: Vec<NodeSyntax>,
}

impl ParsedNodes {
    pub fn new(capture: bool) -> Self {
        Self(if capture {
            ParsedNodesKind::Captured(CapturedNodes::default())
        } else {
            ParsedNodesKind::Plain(vec![])
        })
    }

    pub fn from_nodes(
        nodes: Vec<NodeInput>,
        capture: bool,
        budget: &mut Budget,
    ) -> Result<Self, ParseError> {
        fn unknown(
            nodes: &[NodeInput],
            budget: &mut Budget,
            depth: usize,
        ) -> Result<Vec<NodeSyntax>, ParseError> {
            if nodes.is_empty() {
                return Ok(vec![]);
            }

            budget.nesting(depth)?;
            budget.spend(nodes.len())?;

            nodes
                .iter()
                .map(|node| {
                    Ok(NodeSyntax {
                        source: None,
                        children: unknown(node.children(), budget, depth + 1)?,
                    })
                })
                .collect()
        }

        if capture {
            let syntax = unknown(&nodes, budget, 0)?;
            Ok(Self(ParsedNodesKind::Captured(CapturedNodes {
                nodes,
                syntax,
            })))
        } else {
            Ok(Self(ParsedNodesKind::Plain(nodes)))
        }
    }

    pub fn push(
        &mut self,
        span: Span,
        payload: AnyPayload,
        children: Self,
        source: Option<SourceSyntax>,
    ) -> Result<(), ParseError> {
        match (&mut self.0, children.0) {
            (ParsedNodesKind::Plain(nodes), ParsedNodesKind::Plain(children)) => {
                nodes.push(NodeInput::new(span, payload, children));
            }

            (ParsedNodesKind::Captured(parent), ParsedNodesKind::Captured(children)) => {
                parent
                    .nodes
                    .push(NodeInput::new(span, payload, children.nodes));
                parent.syntax.push(NodeSyntax {
                    source,
                    children: children.syntax,
                });
            }

            _ => return Err(ParseError::InternalError),
        }

        Ok(())
    }

    pub fn into_parts(
        self,
        capture: bool,
    ) -> Result<(Vec<NodeInput>, Vec<NodeSyntax>), ParseError> {
        match (capture, self.0) {
            (true, ParsedNodesKind::Captured(parsed)) => Ok((parsed.nodes, parsed.syntax)),
            (false, ParsedNodesKind::Plain(nodes)) => Ok((nodes, vec![])),
            _ => Err(ParseError::InternalError),
        }
    }
}

fn check_span(source: &str, span: Span, phase: ParsePhase) -> Result<(), ParseError> {
    source.get(span.start..span.end).map(|_| ()).ok_or_else(|| {
        ParseError::invalid_rule(phase, None, span.start, "invalid source syntax span")
    })
}

impl SyntaxTable {
    pub(super) fn finish(
        children: Vec<NodeSyntax>,
        detached: Vec<SyntaxMarker>,
        document: &Document,
        budget: &mut Budget,
    ) -> Result<Self, ParseError> {
        let source = document.source();

        if children.len() != document.children().count() {
            return Err(ParseError::invalid_rule(
                ParsePhase::Block,
                None,
                0,
                "syntax and AST root counts differ",
            ));
        }

        let mut nodes = Vec::with_capacity(document.node_count());
        let mut pending: Vec<_> = children.into_iter().rev().collect();

        for ast in document.nodes() {
            let node = pending.pop().ok_or(ParseError::InternalError)?;

            let phase = if ast.role() == crate::NodeRole::Inline {
                ParsePhase::Inline
            } else {
                ParsePhase::Block
            };

            budget.spend(1)?;

            if node.children.len() != ast.children().count() {
                return Err(ParseError::invalid_rule(
                    phase,
                    None,
                    ast.span().start,
                    "syntax and AST child counts differ",
                ));
            }

            if let Some(facts) = &node.source {
                budget.spend(facts.content.len() + facts.markers.len())?;

                for &span in &facts.content {
                    check_span(source, span, phase)?;
                }

                for marker in &facts.markers {
                    marker.validate(source, phase, budget)?;
                }
            }

            nodes.push(node.source);
            pending.extend(node.children.into_iter().rev());
        }

        budget.spend(detached.len())?;

        for marker in &detached {
            marker.validate(source, ParsePhase::Block, budget)?;
        }

        Ok(Self { nodes, detached })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{DocumentBuilder, NodeData, ParseLimits};

    #[derive(Debug, Clone, PartialEq)]
    struct Opaque;

    impl NodeData for Opaque {
        fn structure() -> &'static markdown_ast::NodeStructure {
            const { &markdown_ast::NodeStructure::opaque() }
        }

        fn payload_bytes(&self) -> usize {
            0
        }
    }

    #[test]
    fn capture_mismatches_are_rejected_before_appending_nodes() {
        let mut parsed = ParsedNodes::new(true);

        assert!(
            parsed
                .push(
                    Span { start: 0, end: 0 },
                    Opaque.into(),
                    ParsedNodes::new(false),
                    None
                )
                .is_err()
        );

        let (nodes, syntax) = parsed.into_parts(true).unwrap();
        assert!(nodes.is_empty());
        assert!(syntax.is_empty());
    }

    #[test]
    fn capture_counts_nodes_instead_of_empty_child_collections_for_nesting() {
        let span = Span { start: 0, end: 0 };
        let mut budget = Budget::new(ParseLimits {
            nesting: 0,
            ..ParseLimits::default()
        });

        let leaf = ParsedNodes::from_nodes(vec![NodeInput::leaf(span, Opaque)], true, &mut budget)
            .unwrap();

        assert_eq!(leaf.into_parts(true).unwrap().1, [NodeSyntax::default()]);

        assert!(
            ParsedNodes::from_nodes(
                vec![NodeInput::new(
                    span,
                    Opaque,
                    vec![NodeInput::leaf(span, Opaque)]
                )],
                true,
                &mut budget,
            )
            .is_err()
        );
    }

    #[test]
    fn prefix_limits_apply_to_attached_and_detached_facts() {
        let span = Span { start: 0, end: 1 };
        let document =
            DocumentBuilder::from_nodes("\t".to_owned(), vec![NodeInput::leaf(span, Opaque)])
                .finish()
                .unwrap();

        for (columns, text, valid) in [
            (4, "    ", true),
            (8, "", true),
            (9, "", false),
            (1, "     ", false),
        ] {
            let marker = SyntaxMarker::Prefix {
                spans: vec![],
                columns,
                text: text.to_owned(),
            };

            for attached in [true, false] {
                let mut facts = SourceSyntax::default();
                let mut detached = Vec::new();

                if attached {
                    facts.markers.push(marker.clone());
                } else {
                    detached.push(marker.clone());
                }

                let nodes = vec![NodeSyntax {
                    source: Some(facts),
                    children: vec![],
                }];
                let mut budget = Budget::new(ParseLimits::default());

                assert_eq!(
                    SyntaxTable::finish(nodes, detached, &document, &mut budget).is_ok(),
                    valid
                );
            }
        }
    }

    #[test]
    fn validation_checks_root_and_nested_sibling_counts() {
        let span = Span { start: 0, end: 0 };
        let document = DocumentBuilder::from_nodes(
            String::new(),
            vec![NodeInput::new(
                span,
                Opaque,
                vec![NodeInput::leaf(span, Opaque)],
            )],
        )
        .finish()
        .unwrap();

        for children in [
            vec![],
            vec![NodeSyntax::default()],
            vec![NodeSyntax {
                source: None,
                children: vec![NodeSyntax::default(), NodeSyntax::default()],
            }],
        ] {
            assert!(
                SyntaxTable::finish(
                    children,
                    vec![],
                    &document,
                    &mut Budget::new(ParseLimits::default())
                )
                .is_err()
            );
        }
    }
}
