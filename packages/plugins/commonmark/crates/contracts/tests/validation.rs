use markdown_ast::{DocumentBuilder, NodeData, NodeInput, NodeRole, Span, ValidationErrorKind};
use markdown_commonmark_contracts::{
    Blockquote, Heading, HeadingLevel, Link, LinkDestination, LinkDestinationKind, LinkForm, List,
    ListItem, ListKind, OrderedDelimiter, OrderedListStart, Paragraph, Text,
};

#[derive(Clone, Debug, PartialEq)]
struct ExternalInline;

impl NodeData for ExternalInline {
    fn structure() -> &'static markdown_ast::NodeStructure {
        const { &markdown_ast::NodeStructure::any(NodeRole::Inline) }
    }

    fn payload_bytes(&self) -> usize {
        0
    }
}

#[derive(Clone, Debug, PartialEq)]
struct ExternalBlock;

impl NodeData for ExternalBlock {
    fn structure() -> &'static markdown_ast::NodeStructure {
        const { &markdown_ast::NodeStructure::any(NodeRole::Block) }
    }

    fn payload_bytes(&self) -> usize {
        0
    }
}

fn span() -> Span {
    Span { start: 0, end: 0 }
}

fn paragraph() -> NodeInput {
    NodeInput::leaf(span(), Paragraph {})
}

#[test]
fn list_items_require_a_direct_list_parent_while_inline_roots_are_valid() {
    let item = NodeInput::new(span(), ListItem {}, vec![paragraph()]);
    assert!(item.validate().is_ok());

    let root = DocumentBuilder::from_nodes(String::new(), vec![item.clone()])
        .finish()
        .unwrap_err();

    assert_eq!(root.kind, ValidationErrorKind::InvalidNode);
    assert_eq!(root.path, [0]);
    assert_eq!(
        root.payload.unwrap().actual.as_deref(),
        Some("document root")
    );

    let foreign = NodeInput::new(span(), ExternalBlock, vec![item]);
    let error = DocumentBuilder::from_nodes(String::new(), vec![foreign])
        .finish()
        .unwrap_err();

    assert_eq!(error.kind, ValidationErrorKind::InvalidNode);
    assert_eq!(error.path, [0, 0]);
    assert_eq!(error.payload_type, Some(std::any::type_name::<ListItem>()));
    assert_eq!(error.span, Some(span()));

    let inline = NodeInput::leaf(
        span(),
        Text {
            value: "plain".into(),
        },
    );
    assert!(
        DocumentBuilder::from_nodes(String::new(), vec![inline])
            .finish()
            .is_ok()
    );
}

#[test]
fn lists_store_one_semantic_kind_and_validate_item_shape() {
    let item = || NodeInput::new(span(), ListItem {}, vec![paragraph()]);

    let list = |start, children| {
        DocumentBuilder::from_nodes(
            String::new(),
            vec![NodeInput::new(
                span(),
                List {
                    kind: ListKind::Ordered {
                        start: OrderedListStart::try_from(start).unwrap(),
                        delimiter: OrderedDelimiter::Period,
                    },
                    tight: true,
                },
                children,
            )],
        )
    };

    assert!(list(3, vec![item(), item()]).finish().is_ok());

    assert!(list(999_999_999, vec![item()]).finish().is_ok());
    assert!(OrderedListStart::try_from(1_000_000_000).is_err());

    for document in [list(3, vec![]), list(3, vec![item(), paragraph()])] {
        assert_eq!(
            document.finish().map_err(|error| error.kind),
            Err(ValidationErrorKind::InvalidNode)
        );
    }

    assert!(
        NodeInput::new(
            span(),
            ListItem {},
            vec![NodeInput::leaf(span(), Text { value: "x".into() })]
        )
        .validate()
        .is_err()
    );
}

#[test]
fn known_block_nodes_cannot_be_children_of_inline_containers() {
    assert!(
        NodeInput::new(span(), Paragraph {}, vec![paragraph()])
            .validate()
            .is_err()
    );

    assert!(
        NodeInput::new(
            span(),
            Heading {
                level: HeadingLevel::try_from(1).unwrap()
            },
            vec![paragraph()],
        )
        .validate()
        .is_err()
    );

    assert!(
        NodeInput::new(
            span(),
            Link {
                destination: LinkDestination {
                    kind: LinkDestinationKind::Relative,
                    url: "/".into(),
                },
                title: None,
                form: LinkForm::Explicit,
            },
            vec![paragraph()],
        )
        .validate()
        .is_err()
    );
}

#[test]
fn parent_contracts_use_external_plugin_roles() {
    assert!(
        NodeInput::new(
            span(),
            Paragraph {},
            vec![NodeInput::leaf(span(), ExternalInline)]
        )
        .validate()
        .is_ok()
    );

    assert!(
        NodeInput::new(
            span(),
            Paragraph {},
            vec![NodeInput::leaf(span(), ExternalBlock)]
        )
        .validate()
        .is_err()
    );

    assert!(
        NodeInput::new(
            span(),
            Blockquote {},
            vec![NodeInput::leaf(span(), ExternalBlock)]
        )
        .validate()
        .is_ok()
    );

    assert!(
        NodeInput::new(
            span(),
            Blockquote {},
            vec![NodeInput::leaf(span(), ExternalInline)]
        )
        .validate()
        .is_err()
    );

    assert!(
        NodeInput::new(
            span(),
            ListItem {},
            vec![NodeInput::leaf(span(), ExternalBlock)]
        )
        .validate()
        .is_ok()
    );

    assert!(
        NodeInput::new(
            span(),
            ListItem {},
            vec![NodeInput::leaf(span(), ExternalInline)]
        )
        .validate()
        .is_err()
    );
}

#[test]
fn serde_checks_numeric_payload_bounds_before_document_construction() {
    for level in [0, 1, 6, 7] {
        let value = serde_json::json!({"level": level});
        let heading = serde_json::from_value::<Heading>(value.clone());
        assert_eq!(heading.is_ok(), (1..=6).contains(&level), "{value}");

        if let Ok(heading) = heading {
            assert_eq!(serde_json::to_value(heading).unwrap(), value);
        }
    }

    for start in [0, 999_999_999, 1_000_000_000] {
        let value = serde_json::json!({"type": "ordered", "start": start, "delimiter": "period"});
        let kind = serde_json::from_value::<ListKind>(value.clone());
        assert_eq!(kind.is_ok(), start <= 999_999_999, "{value}");

        if let Ok(kind) = kind {
            assert_eq!(serde_json::to_value(kind).unwrap(), value);
        }
    }
}

#[cfg(feature = "contracts")]
#[test]
fn constrained_levels_export_inline_integer_bounds() {
    let schema = schemars::schema_for!(Heading);
    let level = &schema.as_value()["properties"]["level"];
    assert_eq!(level["type"], "integer");
    assert_eq!(level["minimum"], 1);
    assert_eq!(level["maximum"], 6);
}
