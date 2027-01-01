use markdown_renderer::Renderer;
use traq_markdown_grammar::Preset;
use traq_markdown_processing::presets::traq::{message, plain_text};

const ID: &str = "00000000-0000-0000-0000-000000000001";

#[test]
fn targets_are_independent_of_display_policy() {
    let origin = "https://q.example.test";

    let renderer = plain_text::preset(origin)
        .map(|p| Renderer::new(&p))
        .unwrap();

    let parser = Preset::TraqV1.parser();

    for (path, label) in [
        ("files", "[添付ファイル]"),
        ("messages", "[引用メッセージ]"),
    ] {
        let url = format!("{origin}/{path}/{ID}");
        let raw = parser.parse(&url).unwrap();

        assert_eq!(flatten(&renderer.render(&raw).unwrap()), label);
        let angle = parser.parse(&format!("<{url}>")).unwrap();

        assert_eq!(flatten(&renderer.render(&angle).unwrap()), label);
        let explicit = parser.parse(&format!("[資料]({url})")).unwrap();

        assert_eq!(
            flatten(&renderer.render(&explicit).unwrap()),
            format!("[資料]({url})")
        );

        let code = parser.parse(&format!("`{url}`")).unwrap();

        assert_eq!(flatten(&renderer.render(&code).unwrap()), url);
    }
}

#[test]
fn message_extraction_and_rendering_share_resource_labels() {
    let origin = "https://q.example.test";
    let parser = Preset::TraqV1.parser();
    let extractor = message::Extractor::new(origin).unwrap();
    let renderer = Renderer::new(&plain_text::preset(origin).unwrap());

    for (path, kind, label) in [
        ("files", "file", "[添付ファイル]"),
        ("messages", "message", "[引用メッセージ]"),
    ] {
        let url = format!("{origin}/{path}/{ID}");
        let embedding = format!(r#"!{{"type":"{kind}","id":"{ID}"}}"#);

        for source in [format!("<{url}>"), embedding] {
            let document = parser.parse(&source).unwrap();

            let message_markdown = if source.starts_with('<') {
                format!("<{label}>")
            } else {
                label.into()
            };

            assert_eq!(
                extractor.extract(&document).unwrap().source_text,
                message_markdown
            );

            assert_eq!(flatten(&renderer.render(&document).unwrap()), label);
        }
    }
}

#[test]
fn explicit_links_and_embeddings_record_the_same_canonical_identity() {
    let origin = "https://q.example.test";
    let id = "ABCDEF00-0000-0000-0000-000000000001";
    let link = format!("[資料]({origin}/files/{id})");
    let embedding = format!(r#"!{{"type":"message","id":"urn:uuid:{id}"}}"#);
    let source = format!("{link} {embedding}");
    let document = Preset::TraqV1.parser().parse(&source).unwrap();
    let message = message::Extractor::new(origin)
        .unwrap()
        .extract(&document)
        .unwrap();

    assert_eq!(message.attachments, [id.to_ascii_lowercase()]);
    assert_eq!(message.citations, [id.to_ascii_lowercase()]);
    assert_eq!(message.source_text, format!("{link} [引用メッセージ]"));
}

fn flatten(text: &str) -> String {
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}

#[test]
fn bare_traq_resource_urls_keep_their_spelling_without_becoming_references() {
    let origin = "https://q.trap.jp";
    let parser = Preset::TraqV1.parser();
    let extractor = message::Extractor::new(origin).unwrap();
    let renderer = Renderer::new(&plain_text::preset(origin).unwrap());

    for path in ["files", "messages"] {
        let source = format!("q.trap.jp/{path}/{ID}");
        let document = parser.parse(&source).unwrap();
        let result = extractor.extract(&document).unwrap();

        assert_eq!(result.source_text, source);
        assert!(result.attachments.is_empty());
        assert!(result.citations.is_empty());
        assert_eq!(flatten(&renderer.render(&document).unwrap()), source);
    }
}
