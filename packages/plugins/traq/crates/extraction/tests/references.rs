use markdown_ast::{DocumentBuilder, NodeInput, Span};
use markdown_extractor::ExtractionPresetBuilder;
use markdown_extractor::Extractor;
use markdown_traq_contracts::{Reference, ReferenceId, ReferenceKind};
use markdown_traq_extraction::{References, references};

#[test]
fn mentions_compare_uuid_identities_in_both_directions() {
    #[derive(serde::Deserialize)]
    struct Case {
        id: String,
        canonical: Option<String>,
    }

    let cases: Vec<Case> = serde_json::from_str(include_str!(
        "../../../../../../tests/fixtures/traq/reference-ids.json"
    ))
    .unwrap();

    assert!(!cases.is_empty());

    for Case { id, canonical } in cases {
        assert_eq!(
            ReferenceId::parse(&id).map(|uuid| uuid.to_string()),
            canonical
        );

        let expected = canonical.is_some();
        let other = canonical.as_deref().unwrap_or(&id);

        for (stored, query) in [(other, id.as_str()), (id.as_str(), other)] {
            let refs = References {
                mentions: vec![stored.into()],
                group_mentions: vec![stored.into()],
                ..Default::default()
            };

            assert_eq!(refs.mentions_user(query, []), expected, "{id:?}");
            assert_eq!(
                refs.mentions_user("", ["invalid", query]),
                expected,
                "{id:?}"
            );
        }
    }
}

#[test]
fn normalized_references_preserve_order_duplicates_and_categories() {
    let mut builder = ExtractionPresetBuilder::new();
    builder.add(&references::plugin()).unwrap();

    let extractor = Extractor::new(&builder.build().unwrap());
    let id = "aabbccdd-0000-0000-0000-000000000001";

    let forms = [
        id.to_owned(),
        id.to_uppercase(),
        id.replace('-', ""),
        format!("{{{id}}}"),
        format!("{{{}}}", id.replace('-', "")),
        format!("urn:uuid:{id}"),
        format!("urn:uuid:{}", id.replace('-', "")),
        "invalid".into(),
        format!("{id}/extra"),
        "あ".repeat(12),
    ];

    let mut roots = vec![];

    for target in [
        ReferenceKind::User,
        ReferenceKind::Group,
        ReferenceKind::Channel,
    ] {
        for id in &forms {
            let position = roots.len();

            roots.push(NodeInput::leaf(
                Span {
                    start: position,
                    end: position + 1,
                },
                Reference {
                    kind: target,
                    id: id.clone().into(),
                    label: "label".into(),
                },
            ));
        }
    }

    let document = DocumentBuilder::from_nodes("x".repeat(roots.len()), roots);
    let result = extractor.extract(&document.finish().unwrap()).unwrap();

    assert_eq!(result.mentions, vec![id; 7]);
    assert_eq!(result.group_mentions, vec![id; 7]);
    assert_eq!(result.channel_links, vec![id; 7]);

    assert_eq!(
        serde_json::to_value(&result).unwrap(),
        serde_json::json!({
            "mentions": vec![id; 7],
            "groupMentions": vec![id; 7],
            "channelLinks": vec![id; 7],
            "embeddings": result.embeddings
        })
    );

    let document = DocumentBuilder::new("");

    assert_eq!(
        extractor.extract(&document.finish().unwrap()).unwrap(),
        References::default()
    );
}
