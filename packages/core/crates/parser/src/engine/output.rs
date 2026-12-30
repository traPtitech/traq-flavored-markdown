use super::{
    Budget, ParseError, ParseLimits,
    syntax::{NodeSyntax, ParsedSyntax, SourceSyntax, SyntaxMarker, SyntaxTable},
};
use crate::{AnyPayload, NodeInput, Span};

pub(super) enum SyntaxCapture {
    Disabled,
    Enabled(Vec<SyntaxMarker>),
}

impl SyntaxCapture {
    pub(super) fn enabled(&self) -> bool {
        matches!(self, Self::Enabled(_))
    }
}

/// Only the output of the current parse can append nodes and their source facts.
pub(super) struct Output {
    pub budget: Budget,
    capture: SyntaxCapture,
}

#[derive(Default)]
pub(super) struct ParsedNodes {
    nodes: Vec<NodeInput>,
    syntax: Vec<NodeSyntax>,
}

impl Output {
    pub fn new(limits: ParseLimits, capture: SyntaxCapture) -> Self {
        Self {
            budget: Budget::new(limits),
            capture,
        }
    }

    pub fn detach(&mut self, markers: Vec<SyntaxMarker>) -> Result<(), ParseError> {
        if let SyntaxCapture::Enabled(detached) = &mut self.capture {
            self.budget.spend(markers.len())?;
            detached.extend(markers);
        }

        Ok(())
    }

    pub fn supplied(&mut self, nodes: Vec<NodeInput>) -> Result<ParsedNodes, ParseError> {
        let count = nodes.iter().map(NodeInput::subtree_len).sum();
        self.budget.reserve_nodes(count)?;

        let mut syntax = Vec::new();
        if self.capture.enabled() {
            if count == nodes.len() {
                self.budget.spend(count)?;
            } else {
                check_supplied_syntax(&nodes, &mut self.budget)?;
            }

            syntax.resize_with(nodes.len(), || NodeSyntax::Supplied);
        }

        Ok(ParsedNodes { nodes, syntax })
    }

    pub fn push(
        &mut self,
        siblings: &mut ParsedNodes,
        span: Span,
        children: ParsedNodes,
        build: impl FnOnce(&mut Budget) -> Result<(AnyPayload, Option<SourceSyntax>), ParseError>,
    ) -> Result<(), ParseError> {
        self.budget.reserve_nodes(1)?;
        let (payload, source) = build(&mut self.budget)?;
        siblings
            .nodes
            .push(NodeInput::new(span, payload, children.nodes));

        if self.capture.enabled() {
            siblings.syntax.push(NodeSyntax::Captured {
                source,
                children: children.syntax,
            });
        }

        Ok(())
    }

    pub fn finish(
        mut self,
        source: String,
        children: ParsedNodes,
    ) -> Result<ParsedSyntax, ParseError> {
        let document = self.budget.finish_document(source, children.nodes)?;

        let syntax = match self.capture {
            SyntaxCapture::Enabled(detached) => {
                SyntaxTable::finish(children.syntax, detached, &document, &mut self.budget)?
            }
            SyntaxCapture::Disabled => SyntaxTable::default(),
        };

        Ok(ParsedSyntax { document, syntax })
    }
}

// Keep the capture budget independent of the compact representation of missing facts.
fn check_supplied_syntax(nodes: &[NodeInput], budget: &mut Budget) -> Result<(), ParseError> {
    budget.spend(nodes.len())?;
    let mut stack = vec![nodes.iter()];

    while let Some(siblings) = stack.last_mut() {
        let Some(node) = siblings.next() else {
            stack.pop();
            continue;
        };

        let children = node.children();
        if !children.is_empty() {
            budget.nesting(stack.len())?;
            budget.spend(children.len())?;
            stack.push(children.iter());
        }
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::NodeData;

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
    fn exhausted_node_limit_stops_before_building_payloads_or_facts() {
        let mut limits = ParseLimits::default();
        limits.document.nodes = 0;
        let mut output = Output::new(limits, SyntaxCapture::Enabled(vec![]));
        let mut roots = ParsedNodes::default();

        let result = output.push(
            &mut roots,
            Span { start: 0, end: 0 },
            ParsedNodes::default(),
            |_| panic!("building a node without a reservation"),
        );

        assert!(matches!(
            result,
            Err(ParseError::ResourceLimit {
                resource: crate::ParseResource::Nodes,
                ..
            })
        ));
        assert!(roots.nodes.is_empty());
        assert!(roots.syntax.is_empty());
    }

    #[test]
    fn capture_counts_nodes_instead_of_empty_child_collections_for_nesting() {
        let span = Span { start: 0, end: 0 };
        let mut output = Output::new(
            ParseLimits {
                nesting: 0,
                ..ParseLimits::default()
            },
            SyntaxCapture::Enabled(vec![]),
        );

        let leaf = output
            .supplied(vec![NodeInput::leaf(span, Opaque)])
            .unwrap();

        assert_eq!(leaf.syntax, [NodeSyntax::Supplied]);

        assert!(
            output
                .supplied(vec![NodeInput::new(
                    span,
                    Opaque,
                    vec![NodeInput::leaf(span, Opaque)]
                )])
                .is_err()
        );
    }

    #[test]
    fn supplied_subtrees_preserve_node_limits_and_following_syntax() {
        let span = Span { start: 0, end: 1 };
        let inputs = || {
            vec![NodeInput::new(
                span,
                Opaque,
                vec![NodeInput::leaf(span, Opaque)],
            )]
        };

        for capture in [SyntaxCapture::Disabled, SyntaxCapture::Enabled(vec![])] {
            let mut limits = ParseLimits::default();
            limits.document.nodes = 1;
            let mut output = Output::new(limits, capture);

            assert!(matches!(
                output.supplied(inputs()),
                Err(ParseError::ResourceLimit {
                    resource: crate::ParseResource::Nodes,
                    actual: Some(2),
                    ..
                })
            ));
        }

        let mut output = Output::new(ParseLimits::default(), SyntaxCapture::Enabled(vec![]));
        let mut parsed = output.supplied(inputs()).unwrap();
        let following = Span { start: 1, end: 2 };
        let facts = SourceSyntax {
            content: vec![following],
            markers: vec![],
        };

        output
            .push(&mut parsed, following, ParsedNodes::default(), |_| {
                Ok((Opaque.into(), Some(facts.clone())))
            })
            .unwrap();

        let parsed = output.finish("ab".into(), parsed).unwrap();
        let entries: Vec<_> = parsed
            .document()
            .nodes()
            .map(|node| parsed.syntax_for(node))
            .collect();

        assert_eq!(entries, [None, None, Some(&facts)]);
    }
}
