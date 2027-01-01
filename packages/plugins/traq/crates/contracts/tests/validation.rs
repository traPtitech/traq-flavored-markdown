use markdown_ast::{NodeInput, Span};
use markdown_traq_contracts::{
    BlankLine, Embedding, EmbeddingKind, Reference, ReferenceKind, Spoiler, StampAnimation,
    StampAnimations, StampEffects, StampHue, StampKind, StampPercentage, StampRgb,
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

#[test]
fn stamp_colors_require_canonical_values_on_the_wire() {
    assert!(StampRgb::try_from(0x1000000).is_err());
    assert!(StampHue::try_from(360).is_err());

    for number in [-0.1, 100.1, f64::NAN, f64::INFINITY, f64::NEG_INFINITY] {
        assert!(StampPercentage::try_from(number).is_err());
    }

    let hsl = |hue: u16, saturation: f64, lightness: f64| serde_json::json!({"type":"hsl_color", "hue":hue, "saturation":saturation, "lightness":lightness});

    for value in [
        serde_json::json!({"type":"hex_color", "rgb": 0x1000000}),
        hsl(360, 50.0, 50.0),
        hsl(10, 101.0, 50.0),
        hsl(10, 50.0, -0.1),
    ] {
        assert!(
            serde_json::from_value::<StampKind>(value.clone()).is_err(),
            "{value}"
        );
    }

    for value in [
        serde_json::json!({"type":"hex_color", "rgb": 0xffffff}),
        hsl(359, 0.0, 100.0),
    ] {
        let kind = serde_json::from_value::<StampKind>(value.clone()).unwrap();
        assert_eq!(serde_json::to_value(kind).unwrap(), value);
    }
}

#[test]
fn animation_limit_applies_to_construction_append_and_deserialization() {
    let full = vec![StampAnimation::Rotate; StampAnimations::MAX];
    let mut animations = StampAnimations::try_from(full.clone()).unwrap();
    assert_eq!(
        animations.try_push(StampAnimation::Flashy),
        Err(StampAnimation::Flashy)
    );

    assert_eq!(animations.as_inner(), &full);

    let mut overflow = full;
    overflow.push(StampAnimation::Flashy);
    let value = serde_json::json!({"animations": overflow, "size": "none"});
    assert!(StampAnimations::try_from(overflow).is_err());
    assert!(serde_json::from_value::<StampEffects>(value).is_err());
}
