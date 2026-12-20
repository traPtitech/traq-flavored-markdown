use markdown_ast::{NodeInput, Span};
use markdown_traq_contracts::{
    BlankLine, Embedding, EmbeddingKind, Reference, ReferenceKind, Spoiler,
};

fn span() -> Span {
    Span { start: 0, end: 0 }
}

#[test]
fn references_embeddings_and_blank_lines_are_leaves() {
    let child = NodeInput::leaf(span(), BlankLine {});

    assert!(
        NodeInput::new(
            span(),
            Reference {
                kind: ReferenceKind::User,
                id: "id".into(),
                label: "label".into(),
            },
            vec![child.clone()],
        )
        .validate()
        .is_err()
    );

    assert!(
        NodeInput::new(
            span(),
            Embedding {
                kind: EmbeddingKind::File,
                id: "id".into(),
                label: "label".into(),
                literal: "{}".into(),
            },
            vec![child.clone()],
        )
        .validate()
        .is_err()
    );

    assert!(
        NodeInput::new(span(), BlankLine {}, vec![child.clone()])
            .validate()
            .is_err()
    );

    assert!(
        NodeInput::new(span(), Spoiler {}, vec![child])
            .validate()
            .is_err()
    );
}
