mod support;

use markdown_ast::{DocumentBuilder, NodeInput, Span};
use markdown_commonmark_contracts::{Heading, Paragraph};
use traq_markdown_features::GrammarProfile;
use traq_markdown_processing::rendering::{PlainTextRenderer, PlainTextRendererOptions};

#[test]
fn plain_text_renderer_preserves_all_plain_text_fixtures() {
    let parser = support::parser(GrammarProfile::TraqV1);

    let renderer = PlainTextRenderer::new(PlainTextRendererOptions {
        origin: "https://q.example.test".into(),
        ..Default::default()
    })
    .unwrap();

    let fixtures: Vec<serde_json::Value> = serde_json::from_str(include_str!(
        "../../../../../../tests/fixtures/traq/processing-plain-text.json"
    ))
    .unwrap();

    assert_eq!(fixtures.len(), 787);

    for fixture in fixtures {
        let document = parser.parse(fixture["source"].as_str().unwrap()).unwrap();

        assert_eq!(
            renderer.render(&document).unwrap(),
            fixture["plainText"].as_str().unwrap(),
            "{}",
            fixture["name"]
        );
    }
}

#[test]
fn plain_text_options_match_the_shared_rendering_cases() {
    #[derive(serde::Deserialize)]
    struct Case {
        source: String,
        options: PlainTextRendererOptions,
        expected: String,
    }

    let cases: Vec<Case> = serde_json::from_str(include_str!(
        "../../../../../../tests/fixtures/traq/plain-text-options.json"
    ))
    .unwrap();

    let parser = support::parser(GrammarProfile::TraqV1);
    assert!(!cases.is_empty());

    for Case {
        source,
        options,
        expected,
    } in cases
    {
        let document = parser.parse(&source).unwrap();
        let renderer = PlainTextRenderer::new(options).unwrap();

        assert_eq!(renderer.render(&document).unwrap(), expected, "{source}");
    }
}

#[test]
fn rendering_depends_on_the_supplied_ast_not_a_grammar_version() {
    let renderer = PlainTextRenderer::new(PlainTextRendererOptions::default()).unwrap();

    for (profile, expected) in [
        (GrammarProfile::Commonmark, "!!secret!!"),
        (GrammarProfile::TraqV1, "██████"),
        (GrammarProfile::Commonmark, "!!secret!!"),
    ] {
        let document = support::parser(profile).parse("!!secret!!").unwrap();

        assert_eq!(renderer.render(&document).unwrap(), expected);
        assert_eq!(document.source(), "!!secret!!");
    }
}

#[test]
fn plain_text_renderer_keeps_math_delimiters_and_explicit_link_destinations() {
    let parser = support::parser(GrammarProfile::TraqV1);
    let renderer = PlainTextRenderer::new(PlainTextRendererOptions::default()).unwrap();

    for (source, expected) in [
        ("$x + y$ and $x$", "$x + y$ and $x$"),
        ("$$\nx^2 + y^2\n$$", "$$ x^2 + y^2 $$"),
        (
            "[**label**](https://example.com \"title\")",
            "[label](https://example.com)",
        ),
        ("https://example.com", "https://example.com"),
    ] {
        let document = parser.parse(source).unwrap();

        assert_eq!(renderer.render(&document).unwrap(), expected, "{source}");
    }
}

#[test]
fn renderer_rejects_invalid_contract_children_before_rendering() {
    let document = DocumentBuilder::from_nodes(
        "x".into(),
        vec![NodeInput::new(
            Span { start: 0, end: 1 },
            Paragraph {},
            vec![NodeInput::leaf(
                Span { start: 0, end: 1 },
                Heading { level: 1 },
            )],
        )],
    );

    assert_eq!(
        document.finish().unwrap_err().kind,
        markdown_ast::ValidationErrorKind::InvalidNode
    );
}
