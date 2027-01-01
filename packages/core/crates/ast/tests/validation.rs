use markdown_ast::{
    DocumentBuilder, NodeData, NodeInput, NodeRole, Span, ValidationErrorKind as Error,
    ValidationLimits,
};

#[derive(Clone, Debug, PartialEq)]
struct Data(bool);

impl NodeData for Data {
    fn structure() -> &'static markdown_ast::NodeStructure {
        const { &markdown_ast::NodeStructure::any(NodeRole::Opaque) }
    }

    fn payload_bytes(&self) -> usize {
        0
    }

    fn validate_payload(&self, _: &[NodeInput]) -> Result<(), markdown_ast::PayloadError> {
        let valid = self.0;

        if valid {
            Ok(())
        } else {
            Err(markdown_ast::PayloadError::new("custom payload invariant"))
        }
    }
}

fn leaf(start: usize, end: usize) -> NodeInput {
    NodeInput::leaf(Span { start, end }, Data(true))
}

#[test]
fn validation_counts_descendants_and_checks_child_bounds() {
    let limits = ValidationLimits {
        source_bytes: 4,
        payload_bytes: 0,
        nodes: 3,
        depth: 2,
    };
    let build = |end, last, limits| {
        let mut builder = DocumentBuilder::new("猫x");
        builder.push(NodeInput::new(
            Span { start: 0, end },
            Data(true),
            vec![leaf(0, 3), last],
        ));
        builder.finish_with_limits(limits)
    };

    assert_eq!(build(4, leaf(3, 4), limits).unwrap().node_count(), 3);

    for (limits, error) in [
        (
            ValidationLimits {
                source_bytes: 3,
                ..limits
            },
            Error::SourceBytes,
        ),
        (ValidationLimits { nodes: 2, ..limits }, Error::Nodes),
        (ValidationLimits { depth: 1, ..limits }, Error::Depth),
    ] {
        assert_eq!(build(4, leaf(3, 4), limits).unwrap_err().kind, error);
    }

    let invalid = NodeInput::leaf(Span { start: 3, end: 4 }, Data(false));
    assert_eq!(
        build(4, invalid, limits).unwrap_err().kind,
        Error::InvalidNode
    );

    for (start, end) in [(1, 3), (3, 2), (0, 5), (0, usize::MAX)] {
        assert_eq!(
            build(4, leaf(start, end), limits).unwrap_err().kind,
            Error::InvalidSpan
        );
    }

    assert_eq!(
        build(3, leaf(3, 4), limits).unwrap_err().kind,
        Error::InvalidSpan
    );
}

#[test]
fn empty_trees_allow_zero_limits_and_deep_trees_do_not_recurse() {
    let limits = ValidationLimits {
        source_bytes: 0,
        payload_bytes: 0,
        nodes: 0,
        depth: 0,
    };
    assert_eq!(
        DocumentBuilder::new("")
            .finish_with_limits(limits)
            .unwrap()
            .node_count(),
        0
    );

    let build = |depth, limits| {
        let mut root = leaf(0, 0);

        for _ in 1..depth {
            root = NodeInput::new(Span { start: 0, end: 0 }, Data(true), vec![root]);
        }

        DocumentBuilder::from_nodes(String::new(), vec![root]).finish_with_limits(limits)
    };

    assert_eq!(build(1, limits).unwrap_err().kind, Error::Nodes);
    assert_eq!(
        build(1, ValidationLimits { nodes: 1, ..limits })
            .unwrap_err()
            .kind,
        Error::Depth
    );
    assert_eq!(
        build(128, ValidationLimits::default()).unwrap_err().kind,
        Error::Depth
    );
    assert_eq!(
        build(
            128,
            ValidationLimits {
                depth: 128,
                nodes: 128,
                ..limits
            }
        )
        .unwrap()
        .node_count(),
        128
    );
}

#[test]
fn deep_inputs_are_stack_safe_before_validation_and_on_rejection() {
    fn deep_input() -> NodeInput {
        let span = Span { start: 0, end: 0 };
        let mut node = leaf(0, 0);

        for _ in 0..32_768 {
            node = NodeInput::new(span, Data(true), vec![node]);
        }

        node
    }

    let input = deep_input();
    let copy = input.clone();

    assert_eq!(input, copy);
    assert!(format!("{input:?}").contains("32769"));
    drop(input);

    let document = DocumentBuilder::from_nodes(String::new(), vec![copy]);
    let error = document.finish().unwrap_err();

    assert_eq!(error.kind, Error::Depth);
    assert_eq!(error.actual, Some(ValidationLimits::default().depth + 1));
}

#[test]
fn input_equality_preserves_branching_and_sibling_order() {
    let span = Span { start: 0, end: 0 };
    let branch = |nodes| NodeInput::new(span, Data(true), nodes);
    let first = || leaf(0, 0);
    let last = || NodeInput::leaf(span, Data(false));
    let tree = branch(vec![branch(vec![first(), last()]), first()]);

    assert_eq!(tree, tree.clone());
    assert_ne!(tree, branch(vec![branch(vec![last(), first()]), first()]));
    assert_ne!(tree, branch(vec![first(), branch(vec![last()]), first()]));
}

#[test]
fn siblings_must_follow_source_order_without_overlapping() {
    let build = |nodes| DocumentBuilder::from_nodes("abcdef".into(), nodes).finish();

    assert_eq!(
        build(vec![leaf(0, 2), leaf(2, 4), leaf(4, 6)])
            .unwrap()
            .node_count(),
        3
    );

    for children in [
        vec![leaf(0, 2), leaf(1, 4), leaf(4, 6)],
        vec![leaf(0, 2), leaf(5, 6), leaf(4, 6)],
        vec![NodeInput::new(
            Span { start: 0, end: 6 },
            Data(true),
            vec![leaf(1, 3), leaf(2, 4)],
        )],
    ] {
        assert_eq!(build(children).unwrap_err().kind, Error::InvalidSpan);
    }
}

#[test]
fn builder_accepts_custom_source_limits() {
    let source_bytes = ValidationLimits::default().source_bytes + 1;
    let build = || DocumentBuilder::new("x".repeat(source_bytes));
    let limits = ValidationLimits {
        source_bytes,
        ..ValidationLimits::default()
    };

    assert_eq!(build().finish().unwrap_err().kind, Error::SourceBytes);
    let document = build().finish_with_limits(limits).unwrap();
    assert_eq!(document.stats().source_bytes, source_bytes);
    assert_eq!(
        document
            .check_limits(ValidationLimits::default())
            .unwrap_err()
            .kind,
        Error::SourceBytes
    );
}

#[derive(Clone, Debug, PartialEq)]
struct Owned(String);

impl NodeData for Owned {
    fn structure() -> &'static markdown_ast::NodeStructure {
        const { &markdown_ast::NodeStructure::any(NodeRole::Inline) }
    }

    fn payload_bytes(&self) -> usize {
        self.0.len()
    }
}

#[test]
fn shared_document_limits() {
    use serde_json::{Value, json};

    fn number(value: &Value) -> usize {
        usize::try_from(value.as_u64().unwrap()).unwrap()
    }

    fn node(input: &Value) -> NodeInput {
        let span = &input["span"];
        let children = input["children"]
            .as_array()
            .into_iter()
            .flatten()
            .map(node)
            .collect();
        NodeInput::new(
            Span {
                start: number(&span["start"]),
                end: number(&span["end"]),
            },
            Owned(input["data"]["value"].as_str().unwrap().to_owned()),
            children,
        )
    }

    let fixture: Value = serde_json::from_str(include_str!(
        "../../../../../tests/fixtures/document-limits.json"
    ))
    .unwrap();
    let document = &fixture["document"];
    let usage = &fixture["usage"];
    let limits = ValidationLimits {
        source_bytes: number(&usage["sourceBytes"]),
        payload_bytes: number(&usage["payloadBytes"]),
        nodes: number(&usage["nodes"]),
        depth: number(&usage["depth"]),
    };
    let build = |limits| {
        let source = document["source"].as_str().unwrap().to_owned();
        let roots = document["children"]
            .as_array()
            .unwrap()
            .iter()
            .map(node)
            .collect();
        DocumentBuilder::from_nodes(source, roots).finish_with_limits(limits)
    };
    build(limits).unwrap();

    for failure in fixture["failures"].as_array().unwrap() {
        let mut reduced = limits;
        let bound = match failure["resource"].as_str().unwrap() {
            "source_bytes" => &mut reduced.source_bytes,
            "payload_bytes" => &mut reduced.payload_bytes,
            "nodes" => &mut reduced.nodes,
            "depth" => &mut reduced.depth,
            name => panic!("unknown resource {name}"),
        };
        *bound = number(&failure["limit"]);

        let error = build(reduced).unwrap_err();
        assert_eq!(error.code(), "resource_limit");
        assert_eq!(json!(error.resource()), failure["resource"]);
        assert_eq!(json!(error.limit), failure["limit"]);
        assert_eq!(json!(error.actual), failure["actual"]);

        let location = failure.get("tree").unwrap_or(&failure["location"]);
        let span = error
            .span
            .map(|span| json!({"start":span.start,"end":span.end}));
        assert_eq!(json!(span), location["span"]);
        assert_eq!(
            json!(error.path),
            location.get("nodePath").cloned().unwrap_or(json!([]))
        );
    }
}

#[test]
fn payload_limit_counts_native_node_data_before_consumption() {
    let build = || {
        DocumentBuilder::from_nodes(
            String::new(),
            vec![
                NodeInput::leaf(Span { start: 0, end: 0 }, Owned("abc".into())),
                NodeInput::leaf(Span { start: 0, end: 0 }, Owned("def".into())),
            ],
        )
    };

    let limits = ValidationLimits {
        payload_bytes: 5,
        ..ValidationLimits::default()
    };

    assert_eq!(
        build()
            .finish_with_limits(limits)
            .map(|view| view.node_count())
            .map_err(|error| error.kind),
        Err(Error::PayloadBytes)
    );

    assert_eq!(
        build()
            .finish_with_limits(ValidationLimits {
                payload_bytes: 6,
                ..limits
            })
            .map(|view| view.node_count()),
        Ok(2)
    );

    let huge = DocumentBuilder::from_nodes(
        String::new(),
        vec![NodeInput::leaf(
            Span { start: 0, end: 0 },
            Owned("x".repeat(ValidationLimits::default().payload_bytes + 1)),
        )],
    );

    assert!(matches!(
        huge.finish().map_err(|error| error.kind),
        Err(Error::PayloadBytes)
    ));
}

#[test]
fn diagnostics_and_scoped_walk_share_tree_coordinates() {
    let build = |valid| {
        DocumentBuilder::from_nodes(
            "abcd".into(),
            vec![
                NodeInput::new(
                    Span { start: 0, end: 3 },
                    Data(true),
                    vec![
                        leaf(0, 1),
                        NodeInput::leaf(Span { start: 1, end: 3 }, Data(valid)),
                    ],
                ),
                leaf(3, 4),
            ],
        )
    };

    let validated = build(true).finish().unwrap();

    let mut locations = vec![];
    let mut seen = vec![];

    validated
        .try_visit(0, |visit, inherited| {
            locations.push((
                visit.node.sibling_index(),
                visit.depth,
                visit.node.parent().is_some(),
            ));
            seen.push((visit.node.span().start, *inherited));
            Ok::<_, ()>(*inherited + 1)
        })
        .unwrap();

    assert_eq!(
        locations,
        [(0, 1, false), (0, 2, true), (1, 2, true), (1, 1, false)]
    );
    assert_eq!(seen, [(0, 0), (0, 1), (1, 1), (3, 0)]);

    let error = build(false).finish().unwrap_err();

    assert_eq!(error.kind, Error::InvalidNode);
    assert_eq!(error.path, [0, 1]);
    assert_eq!(error.span, Some(Span { start: 1, end: 3 }));
    assert_eq!(error.payload_type, Some(std::any::type_name::<Data>()));
    assert_eq!(error.code(), "invalid_node");
}

#[test]
fn checked_owner_reuses_validation() {
    use std::sync::{
        Arc,
        atomic::{AtomicUsize, Ordering},
    };

    #[derive(Debug, Clone)]
    struct Counted(Arc<AtomicUsize>);

    impl PartialEq for Counted {
        fn eq(&self, other: &Self) -> bool {
            Arc::ptr_eq(&self.0, &other.0)
        }
    }

    impl NodeData for Counted {
        fn structure() -> &'static markdown_ast::NodeStructure {
            static STRUCTURE: markdown_ast::NodeStructure = markdown_ast::NodeStructure::opaque();
            &STRUCTURE
        }

        fn payload_bytes(&self) -> usize {
            0
        }

        fn validate_payload(&self, _: &[NodeInput]) -> Result<(), markdown_ast::PayloadError> {
            self.0.fetch_add(1, Ordering::Relaxed);
            Ok(())
        }
    }

    let calls = Arc::new(AtomicUsize::new(0));

    let document = DocumentBuilder::from_nodes(
        "x".into(),
        vec![NodeInput::leaf(
            Span { start: 0, end: 1 },
            Counted(calls.clone()),
        )],
    )
    .finish()
    .unwrap();

    for _ in 0..3 {
        document.check_limits(ValidationLimits::default()).unwrap();
    }

    assert_eq!(calls.load(Ordering::Relaxed), 1);
}

#[test]
fn flat_nodes_preserve_subtrees() {
    let builder = DocumentBuilder::from_nodes(
        "abcd".into(),
        vec![
            NodeInput::new(
                Span { start: 0, end: 3 },
                Data(true),
                vec![
                    NodeInput::new(Span { start: 0, end: 2 }, Data(true), vec![leaf(0, 2)]),
                    leaf(2, 3),
                ],
            ),
            leaf(3, 4),
        ],
    );
    let document = builder.finish().unwrap();
    let root = document.first_child().unwrap();
    let first = root.first_child().unwrap();
    let leaf = first.first_child().unwrap();

    assert_eq!(
        document.nodes().map(|n| n.id().index()).collect::<Vec<_>>(),
        [0, 1, 2, 3, 4]
    );
    assert_eq!(
        root.children().map(|n| n.id().index()).collect::<Vec<_>>(),
        [1, 3]
    );
    assert_eq!(root.descendants().len(), 3);
    assert_eq!(root.next_sibling().unwrap().id().index(), 4);
    assert_eq!(
        leaf.ancestors().map(|n| n.id().index()).collect::<Vec<_>>(),
        [1, 0]
    );
    assert!(leaf.next_sibling().is_none());
    assert!(leaf.first_child().is_none());
    assert!(root.parent().is_none());
    assert_eq!(
        document.node(leaf.id()).unwrap().payload::<Data>(),
        Some(&Data(true))
    );
}

#[test]
fn subtree_sizes_and_sibling_positions_survive_flattening() {
    let span = Span { start: 0, end: 0 };
    let branch = |children| NodeInput::new(span, Data(true), children);
    let nested = branch(vec![leaf(0, 0), leaf(0, 0)]);
    let root = branch(vec![leaf(0, 0), nested, leaf(0, 0)]);

    assert_eq!(root.subtree_len(), 6);
    assert_eq!(root.children()[1].subtree_len(), 3);

    let build = || DocumentBuilder::from_nodes(String::new(), vec![leaf(0, 0), root.clone()]);
    let document = build().finish().unwrap();
    let paths: Vec<_> = document.nodes().map(|node| node.path()).collect();

    assert_eq!(
        paths,
        [
            vec![0],
            vec![1],
            vec![1, 0],
            vec![1, 1],
            vec![1, 1, 0],
            vec![1, 1, 1],
            vec![1, 2]
        ]
    );
    assert_eq!(
        document
            .nodes()
            .map(|node| node.subtree_end())
            .collect::<Vec<_>>(),
        [1, 7, 3, 6, 5, 6, 7]
    );

    let error = build()
        .finish_with_limits(ValidationLimits {
            nodes: 6,
            ..ValidationLimits::default()
        })
        .unwrap_err();

    assert_eq!(error.kind, Error::Nodes);
    assert_eq!(error.path, [1, 1]);
    assert_eq!(error.actual, Some(7));
}

#[test]
fn flat_node_ids_respect_custom_limits() {
    let count = usize::from(u16::MAX) + 2;
    let builder = DocumentBuilder::from_nodes(String::new(), vec![leaf(0, 0); count]);
    let document = builder
        .finish_with_limits(ValidationLimits {
            nodes: count,
            ..ValidationLimits::default()
        })
        .unwrap();
    let last = document.nodes().last().unwrap();

    assert_eq!(last.id().index(), count - 1);
    assert!(last.next_sibling().is_none());
    assert_eq!(document.children().count(), count);
}
