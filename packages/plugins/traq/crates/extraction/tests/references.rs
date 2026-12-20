use markdown_ast::{DocumentBuilder, NodeInput, Span};
use markdown_extractor::ExtractionPresetBuilder;
use markdown_extractor::Extractor;
use markdown_traq_contracts::{Reference, ReferenceKind};
use markdown_traq_extraction::{References, references};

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
