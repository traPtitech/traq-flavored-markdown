use markdown_ast::{DocumentBuilder, NodeInput, Span, ValidationLimits};
use markdown_codec::{Codec, CodecLimits};
mod support;
use markdown_definitions::WireTypeKey;
use support::{Paragraph, Text};

fn codec() -> Codec {
    let mut codec = Codec::default();
    codec.register::<Paragraph>().unwrap();
    codec.register::<Text>().unwrap();
    codec
}

fn deep_json(depth: usize) -> String {
    let mut json = String::from(r#"{"source":"","children":["#);

    for _ in 1..depth {
        json.push_str(r#"{"kind":"<paragraph>","span":{"start":0,"end":0},"data":{},"children":["#);
    }

    json.push_str(r#"{"kind":"<paragraph>","span":{"start":0,"end":0},"data":{}}"#);

    for _ in 1..depth {
        json.push_str("]}");
    }

    json.push_str("]}");
    json.replace("<paragraph>", &Paragraph::wire_key())
}

#[test]
fn bounded_input_and_output_accept_the_boundary() {
    let codec = codec();
    let span = Span { start: 0, end: 3 };

    let document = DocumentBuilder::from_nodes(
        "猫".into(),
        vec![NodeInput::leaf(
            span,
            Text {
                value: "猫".into()
            },
        )],
    );

    let document = document.finish().unwrap();
    let bytes = codec.encode(&document).unwrap();

    let limits = CodecLimits {
        json_bytes: bytes.len(),
        document: ValidationLimits {
            source_bytes: 3,
            payload_bytes: 3,
            nodes: 1,
            depth: 1,
        },
    };

    assert_eq!(codec.decode_with_limits(&bytes, limits).unwrap(), document);

    for lower in [
        CodecLimits {
            json_bytes: bytes.len() - 1,
            ..limits
        },
        CodecLimits {
            document: ValidationLimits {
                source_bytes: 2,
                ..limits.document
            },
            ..limits
        },
        CodecLimits {
            document: ValidationLimits {
                nodes: 0,
                ..limits.document
            },
            ..limits
        },
        CodecLimits {
            document: ValidationLimits {
                depth: 0,
                ..limits.document
            },
            ..limits
        },
    ] {
        assert!(codec.decode_with_limits(&bytes, lower).is_err());
    }

    let invalid = NodeInput::leaf(
        Span { start: 1, end: 3 },
        Text {
            value: "猫".into()
        },
    );
    assert!(
        DocumentBuilder::from_nodes("猫".into(), vec![invalid])
            .finish()
            .is_err()
    );

    let text = String::from_utf8(bytes).unwrap();

    assert!(
        codec
            .decode(text.replace("\"start\":0", "\"start\":1").as_bytes())
            .is_err()
    );

    let at_limit = codec.decode(deep_json(64).as_bytes()).unwrap();

    assert!(codec.encode(&at_limit).is_ok());

    for depth in [65, 5000] {
        assert!(
            codec
                .decode(deep_json(depth).as_bytes())
                .unwrap_err()
                .resource()
                == Some("depth")
        );
    }

    let document = DocumentBuilder::from_nodes(
        "猫".into(),
        vec![NodeInput::leaf(
            span,
            Text {
                value: "x".repeat(8 * 1024 * 1024),
            },
        )],
    );

    assert!(
        codec
            .encode(&document.finish().unwrap())
            .unwrap_err()
            .resource()
            == Some("json_bytes")
    );
}

#[test]
fn ambiguous_or_unknown_input_is_rejected() {
    let codec = codec();

    let doc = codec
        .encode(
            &DocumentBuilder::from_nodes(
                "".into(),
                vec![NodeInput::leaf(
                    Span { start: 0, end: 0 },
                    Text { value: "".into() },
                )],
            )
            .finish()
            .unwrap(),
        )
        .unwrap();

    let json = String::from_utf8(doc).unwrap();

    for bad in [
        json.replace("\"source\":\"\"", "\"source\":\"\",\"source\":\"\""),
        json.replace("\"value\":\"\"", "\"value\":\"\",\"value\":\"\""),
        json.replace("\"value\":\"\"", "\"value\":\"\",\"unknown\":0"),
        json.replace("\"start\":0", "\"start\":0,\"start\":0"),
        json.replace("\"data\":", "\"unknown\":0,\"data\":"),
        json.replace(&Text::wire_key(), "unregistered::Missing"),
        format!("{json} true"),
    ] {
        assert!(codec.decode(bad.as_bytes()).is_err());
    }

    assert!(codec.decode(&[0xff]).is_err());
}

#[test]
fn overlapping_siblings_are_rejected_at_both_codec_boundaries() {
    let codec = codec();

    let build = |start| {
        DocumentBuilder::from_nodes(
            "abc".into(),
            vec![
                NodeInput::leaf(Span { start: 0, end: 2 }, Text { value: "ab".into() }),
                NodeInput::leaf(Span { start, end: 3 }, Text { value: "c".into() }),
            ],
        )
    };

    let mut encoded: serde_json::Value =
        serde_json::from_slice(&codec.encode(&build(2).finish().unwrap()).unwrap()).unwrap();

    assert!(build(1).finish().is_err());

    encoded["children"][1]["span"]["start"] = serde_json::json!(1);

    assert!(
        codec
            .decode(&serde_json::to_vec(&encoded).unwrap())
            .is_err()
    );
}

#[test]
fn custom_limits_round_trip_above_the_default_source_budget() {
    let codec = codec();
    let source = "x".repeat(ValidationLimits::default().source_bytes + 1);

    let source_bytes = source.len();
    let mut document = DocumentBuilder::new(source.clone());
    document.push(NodeInput::leaf(
        Span {
            start: 0,
            end: source_bytes,
        },
        Text { value: source },
    ));

    let limits = CodecLimits {
        json_bytes: 8 * 1024 * 1024,
        document: ValidationLimits {
            source_bytes,
            ..ValidationLimits::default()
        },
    };

    let document = document.finish_with_limits(limits.document).unwrap();
    assert!(codec.encode(&document).is_err());
    let bytes = codec.encode_with_limits(&document, limits).unwrap();

    assert!(codec.decode(&bytes).is_err());
    assert_eq!(codec.decode_with_limits(&bytes, limits).unwrap(), document);

    assert!(
        codec
            .encode_with_limits(
                &document,
                CodecLimits {
                    json_bytes: bytes.len() - 1,
                    ..limits
                }
            )
            .is_err()
    );
}

#[test]
fn payload_limit_is_enforced_by_both_codec_directions() {
    let codec = codec();

    let document = DocumentBuilder::from_nodes(
        String::new(),
        vec![
            NodeInput::leaf(
                Span { start: 0, end: 0 },
                Text {
                    value: "abc".into(),
                },
            ),
            NodeInput::leaf(
                Span { start: 0, end: 0 },
                Text {
                    value: "def".into(),
                },
            ),
        ],
    );

    let document = document.finish().unwrap();
    let bytes = codec.encode(&document).unwrap();

    let limits = CodecLimits {
        json_bytes: bytes.len(),
        document: ValidationLimits {
            payload_bytes: 5,
            ..ValidationLimits::default()
        },
    };

    assert!(
        codec
            .encode_with_limits(&document, limits)
            .unwrap_err()
            .resource()
            == Some("payload_bytes")
    );

    assert!(
        codec
            .decode_with_limits(&bytes, limits)
            .unwrap_err()
            .resource()
            == Some("payload_bytes")
    );
}

#[test]
fn decode_failures_keep_field_contract_span_and_nested_path() {
    use markdown_codec::ErrorKind;
    let codec = codec();

    let mut json = serde_json::json!({
        "source": "é",
        "children": [{"kind": Paragraph::wire_key(), "data": {}, "span": {"start":0,"end":2}, "children": [
            {"kind": Text::wire_key(), "data":{"value":"é"}, "span":{"start":1,"end":2}}
        ]}]
    });

    let error = codec
        .decode(&serde_json::to_vec(&json).unwrap())
        .unwrap_err();

    assert!(matches!(error.kind, ErrorKind::InvalidSpan { .. }));
    assert_eq!(error.path, [0, 0]);
    assert_eq!(error.span, Some(Span { start: 1, end: 2 }));
    json["children"][0]["children"][0]["span"]["start"] = 0.into();
    json["children"][0]["children"][0]["kind"] = "missing.payload".into();

    let error = codec
        .decode(&serde_json::to_vec(&json).unwrap())
        .unwrap_err();

    assert!(
        matches!(error.kind, ErrorKind::UnknownContract { ref name } if name == "missing.payload")
    );

    assert_eq!(error.path, [0, 0]);
    json["children"][0]["children"][0]
        .as_object_mut()
        .unwrap()
        .remove("kind");

    let error = codec
        .decode(&serde_json::to_vec(&json).unwrap())
        .unwrap_err();
    assert!(matches!(error.kind, ErrorKind::MissingField { ref name } if name == "kind"));
    assert_eq!(error.path, [0, 0]);
    assert_eq!(error.span, Some(Span { start: 0, end: 2 }));

    json["children"][0]["children"][0]["kind"] = Text::wire_key().into();

    json["children"][0]["children"][0]
        .as_object_mut()
        .unwrap()
        .remove("data");

    let error = codec
        .decode(&serde_json::to_vec(&json).unwrap())
        .unwrap_err();

    assert!(matches!(error.kind, ErrorKind::MissingField { ref name } if name == "data"));
    assert_eq!(error.path, [0, 0]);
    assert_eq!(error.span, Some(Span { start: 0, end: 2 }));
}

#[test]
fn escaped_keys_and_contracts_match_their_unescaped_spelling() {
    let json = r#"{"sour\u0063e":"x","children":[{"ki\u006ed":"test.te\u0078t","span":{"start":0,"end":1},"data":{"v\u0061lue":"x"}}]}"#;
    let codec = codec();
    let document = codec.decode(json.as_bytes()).unwrap();

    assert_eq!(
        document
            .first_child()
            .unwrap()
            .payload::<Text>()
            .unwrap()
            .value,
        "x"
    );

    for duplicate in [
        json.replace(r#""ki\u006ed":"#, r#""kind":"test.text","ki\u006ed":"#),
        json.replace(r#""v\u0061lue":"#, r#""value":"x","v\u0061lue":"#),
    ] {
        let error = codec.decode(duplicate.as_bytes()).unwrap_err();
        assert_eq!(error.path, [0]);
        assert!(matches!(error.kind, markdown_codec::ErrorKind::Json(_)));
    }
}

#[test]
fn node_limits_apply_before_reading_the_next_element() {
    let codec = codec();
    let limits = CodecLimits {
        document: ValidationLimits {
            nodes: 1,
            depth: 1,
            ..Default::default()
        },
        ..Default::default()
    };

    let json = r#"{"source":"","children":[{"kind":"test.paragraph","span":{"start":0,"end":0},"data":{},"children":[]}]}"#;
    assert!(codec.decode_with_limits(json.as_bytes(), limits).is_ok());

    for (input, path) in [
        (json.replace("[]", "[null]"), vec![0, 0]),
        (json.replace("}]}", "},null]}"), vec![1]),
    ] {
        let error = codec
            .decode_with_limits(input.as_bytes(), limits)
            .unwrap_err();
        assert_eq!(error.path, path);
        assert_eq!(error.resource(), Some("nodes"));
    }

    let error = codec
        .decode_with_limits(
            deep_json(2).as_bytes(),
            CodecLimits {
                document: ValidationLimits {
                    nodes: 2,
                    ..limits.document
                },
                ..limits
            },
        )
        .unwrap_err();

    assert_eq!(error.path, [0, 0]);
    assert_eq!(error.resource(), Some("depth"));
}
