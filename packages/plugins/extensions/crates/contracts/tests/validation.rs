use markdown_ast::{DocumentBuilder, NodeData, NodeInput, NodeRole, Span, ValidationErrorKind};
use markdown_extensions_contracts::{
    Alignment, BlockMath, Cell, HeaderRow, InlineMath, Row, Table, TableAlignments,
};

fn span() -> Span {
    Span { start: 0, end: 0 }
}

fn cell() -> NodeInput {
    NodeInput::leaf(span(), Cell {})
}

fn row(header: bool, cells: Vec<NodeInput>) -> NodeInput {
    NodeInput::new(
        span(),
        if header {
            markdown_ast::AnyPayload::new(HeaderRow {})
        } else {
            markdown_ast::AnyPayload::new(Row {})
        },
        cells,
    )
}

fn table(rows: Vec<NodeInput>) -> DocumentBuilder {
    DocumentBuilder::from_nodes(
        String::new(),
        vec![NodeInput::new(
            span(),
            Table {
                alignments: vec![None, Some(Alignment::Right)].try_into().unwrap(),
            },
            rows,
        )],
    )
}

#[test]
fn rows_and_cells_require_their_direct_containers() {
    for detached in [cell(), row(true, vec![cell()]), row(false, vec![cell()])] {
        let payload_type = detached.payload_type_name();
        assert!(detached.validate().is_ok());

        let root = DocumentBuilder::from_nodes(String::new(), vec![detached.clone()])
            .finish()
            .unwrap_err();

        assert_eq!(root.kind, ValidationErrorKind::InvalidNode);
        assert_eq!(root.path, [0]);
        assert_eq!(root.payload_type, Some(payload_type));

        let foreign = NodeInput::new(span(), ExternalBlock, vec![detached]);
        let error = DocumentBuilder::from_nodes(String::new(), vec![foreign])
            .finish()
            .unwrap_err();

        assert_eq!(error.kind, ValidationErrorKind::InvalidNode);
        assert_eq!(error.path, [0, 0]);
        assert_eq!(error.payload_type, Some(payload_type));
        assert_eq!(error.span, Some(span()));
    }
}

#[test]
fn tables_have_one_header_and_columns_are_defined_once() {
    let header = || row(true, vec![cell(), cell()]);
    let body = || row(false, vec![cell(), cell()]);

    assert!(table(vec![header(), body()]).finish().is_ok());

    for rows in [
        vec![],
        vec![body()],
        vec![header(), header()],
        vec![header(), row(false, vec![cell()])],
        vec![
            header(),
            row(
                false,
                vec![
                    cell(),
                    NodeInput::leaf(
                        span(),
                        Table {
                            alignments: vec![None].try_into().unwrap(),
                        },
                    ),
                ],
            ),
        ],
    ] {
        assert_eq!(
            table(rows).finish().map_err(|error| error.kind),
            Err(ValidationErrorKind::InvalidNode)
        );
    }
}

#[test]
fn table_columns_are_nonempty_before_tree_validation() {
    assert!(TableAlignments::try_from(Vec::new()).is_err());
    assert!(serde_json::from_str::<Table>(r#"{"alignments":[]}"#).is_err());

    let wire = serde_json::json!({"alignments": [null, "right"]});
    let table = serde_json::from_value::<Table>(wire.clone()).unwrap();
    assert_eq!(table.alignments.as_inner(), &[None, Some(Alignment::Right)]);
    assert_eq!(serde_json::to_value(table).unwrap(), wire);
}

#[test]
fn math_nodes_are_leaves() {
    let child = cell();

    assert!(
        NodeInput::new(span(), InlineMath { tex: "x".into() }, vec![child.clone()],)
            .validate()
            .is_err()
    );

    assert!(
        NodeInput::new(span(), BlockMath { tex: "x".into() }, vec![child],)
            .validate()
            .is_err()
    );
}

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

#[test]
fn table_cells_accept_external_inline_nodes_only() {
    assert!(
        NodeInput::new(
            span(),
            Cell {},
            vec![NodeInput::leaf(span(), ExternalInline)]
        )
        .validate()
        .is_ok()
    );

    assert!(
        NodeInput::new(
            span(),
            Cell {},
            vec![NodeInput::leaf(span(), ExternalBlock)]
        )
        .validate()
        .is_err()
    );
}
