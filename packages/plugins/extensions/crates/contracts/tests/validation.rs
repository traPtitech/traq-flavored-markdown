use markdown_ast::{DocumentBuilder, NodeData, NodeInput, NodeRole, Span, ValidationErrorKind};
use markdown_extensions_contracts::{
    Alignment, BlockMath, Cell, HeaderRow, InlineMath, Row, Table,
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
                alignments: vec![None, Some(Alignment::Right)],
            },
            rows,
        )],
    )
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
                    NodeInput::leaf(span(), Table { alignments: vec![] }),
                ],
            ),
        ],
    ] {
        assert_eq!(
            table(rows).finish().map_err(|error| error.kind),
            Err(ValidationErrorKind::InvalidNode)
        );
    }

    let empty_columns = DocumentBuilder::from_nodes(
        String::new(),
        vec![NodeInput::new(
            span(),
            Table { alignments: vec![] },
            vec![header()],
        )],
    );

    assert!(empty_columns.finish().is_err());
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
        static STRUCTURE: markdown_ast::NodeStructure = markdown_ast::NodeStructure {
            role: NodeRole::Inline,
            children: markdown_ast::ChildStructure::Any,
        };

        &STRUCTURE
    }

    fn payload_bytes(&self) -> usize {
        0
    }
}

#[derive(Clone, Debug, PartialEq)]
struct ExternalBlock;

impl NodeData for ExternalBlock {
    fn structure() -> &'static markdown_ast::NodeStructure {
        static STRUCTURE: markdown_ast::NodeStructure = markdown_ast::NodeStructure {
            role: NodeRole::Block,
            children: markdown_ast::ChildStructure::Any,
        };

        &STRUCTURE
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
