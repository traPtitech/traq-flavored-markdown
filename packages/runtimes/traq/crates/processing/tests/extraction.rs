use traq_markdown_grammar::Document;
use traq_markdown_grammar::bindings;
use traq_markdown_grammar::{DocumentBuilder, NodeInput, Span};
use traq_markdown_processing::extraction::{MessageExtractor, MessageExtractorOptions};

fn parse(source: &str) -> Document {
    bindings::parser("traq.v1").unwrap().parse(source).unwrap()
}

#[test]
fn extractor_consumes_ast_and_preserves_message_metadata() {
    let extractor = MessageExtractor::new(MessageExtractorOptions {
        origin: "https://q.example.test".into(),
    })
    .unwrap();

    let id = "00000000-0000-0000-0000-000000000001";
    let user = format!(r#"!{{"type":"user","id":"{id}","raw":"@alice"}}"#);
    let file = format!(r#"!{{"type":"file","id":"{id}"}}"#);
    let citation = format!(r#"!{{"type":"message","id":"{id}"}}"#);

    let source =
        format!("**{user}**\n{file} !!{citation}!!\n<https://q.example.test/files/{id}>\n");

    let document = parse(&source);
    let result = extractor.extract(&document).unwrap();

    assert_eq!(result.references.mentions, [id]);
    assert_eq!(result.attachments, [id, id]);
    assert_eq!(result.citations, [id]);
    assert!(result.message_markdown.contains("**@alice**"));
    assert!(result.message_markdown.contains("!![引用メッセージ]!!"));
    assert_eq!(extractor.extract(&document).unwrap(), result);
    assert_eq!(document.source(), source);
}

#[test]
fn extractor_uses_supplied_ast_regardless_of_grammar() {
    let extractor = MessageExtractor::new(MessageExtractorOptions::default()).unwrap();
    let source = r#"!{"type":"user","id":"00000000-0000-0000-0000-000000000001","raw":"@alice"}"#;

    let common = bindings::parser("commonmark")
        .unwrap()
        .parse(source)
        .unwrap();

    let traq = parse(source);

    assert!(
        extractor
            .extract(&common)
            .unwrap()
            .references
            .mentions
            .is_empty()
    );

    assert_eq!(
        extractor.extract(&traq).unwrap().references.mentions.len(),
        1
    );

    assert!(
        extractor
            .extract(&common)
            .unwrap()
            .references
            .mentions
            .is_empty()
    );
}

#[test]
fn invalid_ast_and_oversized_configuration_are_rejected() {
    assert!(
        MessageExtractor::new(MessageExtractorOptions {
            origin: "x".repeat(2049)
        })
        .is_err()
    );

    let extractor = MessageExtractor::new(MessageExtractorOptions::default()).unwrap();
    let text = parse("text");
    let mut invalid = DocumentBuilder::new(text.source());
    invalid.push(NodeInput::leaf(
        Span { start: 0, end: 5 },
        text.first_child().unwrap().data().clone(),
    ));

    assert!(invalid.finish().is_err());

    assert_eq!(
        extractor
            .extract(&parse("**after**"))
            .unwrap()
            .message_markdown,
        "**after**"
    );
}

#[test]
fn source_edit_consumers_require_a_canonical_ast() {
    use traq_markdown_processing::presets::traq::embedding;

    let parser = bindings::parser("traq.v1").unwrap();

    let user = |name: &str| {
        format!(r#"!{{"type":"user","id":"00000000-0000-0000-0000-000000000001","raw":"@{name}"}}"#)
    };

    let original = parser
        .parse_inline(&format!("{} {}", user("alice"), user("bob")))
        .unwrap();

    let extractor = MessageExtractor::new(MessageExtractorOptions::default()).unwrap();

    let roots: Vec<_> = original
        .children()
        .map(|node| NodeInput::leaf(node.span(), node.data().clone()))
        .collect();
    let mut reordered = roots.clone();
    reordered.reverse();
    let mut duplicated = roots.clone();
    duplicated.extend_from_slice(&roots);
    let mut crossing = roots;
    let last = original.children().last().unwrap();
    let span = Span {
        start: crossing[0].span().end - 1,
        ..last.span()
    };
    *crossing.last_mut().unwrap() = NodeInput::leaf(span, last.data().clone());

    for roots in [reordered, duplicated, crossing] {
        let document = DocumentBuilder::from_nodes(original.source().into(), roots);
        assert_eq!(
            document.finish().unwrap_err().kind,
            markdown_ast::ValidationErrorKind::InvalidSpan
        );
    }

    assert_eq!(
        extractor.extract(&original).unwrap().message_markdown,
        "@alice @bob"
    );

    let mentions = parser.parse_inline("@alice **@bob**").unwrap();
    let expected = embedding::plan(&mentions).unwrap();

    assert_eq!(embedding::plan(&mentions).unwrap(), expected);
}

#[test]
fn aggregate_extraction_validates_each_node_once() {
    use markdown_ast::{NodeData, NodeRole};

    use std::sync::{
        Arc,
        atomic::{AtomicUsize, Ordering},
    };

    #[derive(Clone, Debug)]
    struct Counted(Arc<AtomicUsize>);

    impl PartialEq for Counted {
        fn eq(&self, other: &Self) -> bool {
            Arc::ptr_eq(&self.0, &other.0)
        }
    }

    impl NodeData for Counted {
        fn structure() -> &'static markdown_ast::NodeStructure {
            static STRUCTURE: markdown_ast::NodeStructure = markdown_ast::NodeStructure {
                role: NodeRole::Opaque,
                children: markdown_ast::ChildStructure::Any,
            };

            &STRUCTURE
        }

        fn payload_bytes(&self) -> usize {
            0
        }

        fn validate_payload(&self, _: &[NodeInput]) -> Result<(), markdown_ast::PayloadError> {
            let valid = {
                self.0.fetch_add(1, Ordering::Relaxed);
                true
            };

            if valid {
                Ok(())
            } else {
                Err(markdown_ast::PayloadError::new("custom payload invariant"))
            }
        }
    }

    let calls = Arc::new(AtomicUsize::new(0));

    let document = DocumentBuilder::from_nodes(
        String::new(),
        vec![NodeInput::leaf(
            Span { start: 0, end: 0 },
            Counted(calls.clone()),
        )],
    );

    let extractor = MessageExtractor::new(MessageExtractorOptions::default()).unwrap();
    let document = document.finish().unwrap();
    extractor.extract(&document).unwrap();
    extractor.extract(&document).unwrap();

    assert_eq!(calls.load(Ordering::Relaxed), 1);
}

#[test]
fn aggregate_analysis_matches_the_standalone_policies() {
    use markdown_extractor::Extractor as ReferenceExtractor;
    use traq_markdown_processing::presets::traq::{message, references};

    let origin = "https://q.example.test";
    let id = "00000000-0000-0000-0000-000000000001";
    let user = format!(r#"!{{"type":"user","id":"{id}","raw":"@alice"}}"#);
    let file = format!(r#"!{{"type":"file","id":"{id}"}}"#);
    let parser = bindings::parser("traq.v1").unwrap();

    let aggregate = MessageExtractor::new(MessageExtractorOptions {
        origin: origin.into(),
    })
    .unwrap();

    let reference = ReferenceExtractor::new(&references::preset().unwrap());
    let message = message::Extractor::new(origin).unwrap();

    for source in [
        format!("{user} {file} https://q.example.test/files/{id}"),
        format!("@alice [@bob]({origin}/messages/{id}) ![@carol](/image) #general"),
        format!("!!{user}!! `{file}`\n\n> @someone"),
    ] {
        let document = parser.parse(&source).unwrap();
        let result = aggregate.extract(&document).unwrap();
        let standalone_message = message.extract(&document).unwrap();

        assert_eq!(
            result.references,
            reference.extract(&document).unwrap(),
            "{source}"
        );

        assert_eq!(
            result.message_markdown, standalone_message.source_text,
            "{source}"
        );

        assert_eq!(
            result.attachments, standalone_message.attachments,
            "{source}"
        );

        assert_eq!(result.citations, standalone_message.citations, "{source}");
    }
}

#[test]
fn custom_parser_limits_flow_through_validated_consumers() {
    use markdown_ast::{ValidationError, ValidationLimits};
    use traq_markdown_grammar::ParseLimits;
    use traq_markdown_processing::presets::traq::{embedding, message};
    use traq_markdown_processing::rendering::{PlainTextRenderer, PlainTextRendererOptions};

    let source = "x".repeat(ValidationLimits::default().source_bytes + 1);

    let document_limits = ValidationLimits {
        source_bytes: source.len(),
        ..ValidationLimits::default()
    };

    let parser = bindings::parser("traq.v1")
        .unwrap()
        .with_limits(ParseLimits {
            document: document_limits,
            ..ParseLimits::default()
        });

    let document = parser.parse(&source).unwrap();

    assert!(matches!(
        document.check_limits(ValidationLimits::default()),
        Err(ValidationError {
            kind: markdown_ast::ValidationErrorKind::SourceBytes,
            ..
        })
    ));

    let validated = &document;

    let renderer = PlainTextRenderer::new(PlainTextRendererOptions::default()).unwrap();
    let extractor = MessageExtractor::new(MessageExtractorOptions::default()).unwrap();

    assert_eq!(renderer.render(validated).unwrap(), source);
    assert_eq!(
        extractor.extract(validated).unwrap().message_markdown,
        source
    );

    assert_eq!(
        message::Extractor::new("")
            .unwrap()
            .extract(validated)
            .unwrap()
            .source_text,
        source
    );

    assert_eq!(embedding::unembed(validated).unwrap(), source);
}

#[test]
fn native_reference_payload_is_bounded_before_extraction() {
    use markdown_ast::ValidationLimits;
    use markdown_traq_contracts::{Reference, ReferenceKind};

    let document = DocumentBuilder::from_nodes(
        String::new(),
        vec![NodeInput::leaf(
            Span { start: 0, end: 0 },
            Reference {
                kind: ReferenceKind::User,
                id: String::new().into(),
                label: "x".repeat(ValidationLimits::default().payload_bytes + 1),
            },
        )],
    );

    assert_eq!(
        document.finish().unwrap_err().kind,
        markdown_ast::ValidationErrorKind::PayloadBytes
    );
}
