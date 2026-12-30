#[path = "../../../../../../tests/support/commonmark_html.rs"]
mod html;

use markdown_commonmark_syntax::{Syntax, html as syntax_html, rules};
use markdown_parser::GrammarBuilder;
use markdown_parser::Parser;

#[test]
fn independent_link_and_image_plugins_share_one_reference_provider() {
    use markdown_commonmark_contracts::{Image, Link};

    let links = Syntax::new();
    let images = Syntax::new();
    let mut builder = GrammarBuilder::new();
    builder.add(&links.core).unwrap();
    let link = builder.add(&links.link).unwrap();
    builder.add(&images.image).unwrap();

    builder
        .before(&images.block.definition, &links.block.blank)
        .unwrap();
    builder
        .before(&links.inline.link, &images.inline.close)
        .unwrap();

    let source = "[a][ref] ![b][ref]\n\n[ref]: /asset";
    let parsed = builder
        .build_parser()
        .unwrap()
        .parse_with_syntax(source)
        .unwrap();
    let paragraph = parsed.document().first_child().unwrap();

    assert_eq!(parsed.detached().len(), 1);
    assert!(paragraph.first_child().unwrap().payload::<Link>().is_some());
    assert!(
        paragraph
            .children()
            .last()
            .unwrap()
            .payload::<Image>()
            .is_some()
    );

    builder.remove(&link).unwrap();
    let image = builder
        .build_parser()
        .unwrap()
        .parse("![b][ref]\n\n[ref]: /asset")
        .unwrap();
    assert!(image.nodes().any(|node| node.payload::<Image>().is_some()));
}

#[test]
fn heading_selection_controls_both_atx_and_setext_but_not_thematic_breaks() {
    use markdown_commonmark_contracts::{Heading, Paragraph, ThematicBreak};

    let syntax = Syntax::new();
    let mut builder = GrammarBuilder::new();
    builder.add(&syntax.core).unwrap();

    let parser = Parser::new(&builder.build().unwrap());

    for source in ["# abc", "abc\n===", "abc\n---"] {
        let document = parser.parse(source).unwrap();
        assert_eq!(document.children().count(), 1);
        assert!(
            document
                .children()
                .next()
                .unwrap()
                .payload::<Paragraph>()
                .is_some()
        );
    }

    builder.add(&syntax.thematic).unwrap();
    let parser = Parser::new(&builder.build().unwrap());
    let split = parser.parse("abc\n---").unwrap();
    assert_eq!(split.children().count(), 2);
    assert!(
        split
            .children()
            .nth(1)
            .unwrap()
            .payload::<ThematicBreak>()
            .is_some()
    );

    for _ in 0..2 {
        let registered = builder.add(&syntax.heading).unwrap();
        let parser = Parser::new(&builder.build().unwrap());

        for (source, expected) in [("# abc", 1), ("abc\n===", 1), ("abc\n---", 2)] {
            let document = parser.parse(source).unwrap();
            assert_eq!(document.children().count(), 1);
            let node = document.children().next().unwrap();
            assert_eq!(node.payload::<Heading>().unwrap().level, expected);
        }

        builder.remove(&registered).unwrap();
        let parser = Parser::new(&builder.build().unwrap());
        let plain = parser.parse("abc\n===").unwrap();
        assert!(
            plain
                .children()
                .next()
                .unwrap()
                .payload::<Paragraph>()
                .is_some()
        );
    }
}

fn parser() -> Parser {
    let syntax = Syntax::default();
    let mut builder = GrammarBuilder::new();
    syntax.register(&mut builder).unwrap();
    builder.add(syntax_html::plugin()).unwrap();

    builder
        .before_id(rules::HTML_INLINE, rules::ENTITY)
        .unwrap();

    builder
        .before_id(rules::HTML_BLOCK, rules::HEADING)
        .unwrap();

    Parser::new(&builder.build().unwrap())
}

#[test]
fn inline_html_charges_the_scanned_prefix_on_matches_and_failures() {
    let parser = parser();
    let source = format!("text {}", "<b>x</b>".repeat(500));
    let document = parser.parse(&source).unwrap();
    let tag_count = document
        .nodes()
        .filter(|node| {
            node.payload::<markdown_commonmark_contracts::HtmlInline>()
                .is_some()
        })
        .count();

    assert_eq!(tag_count, 1000);
    parser
        .parse(&format!("text {}", "<b<".repeat(1_000)))
        .unwrap();

    let source = format!("text {}", "<!--oops ".repeat(1_000));
    assert!(matches!(
        parser.parse(&source),
        Err(markdown_parser::ParseError::ResourceLimit {
            resource: markdown_parser::ParseResource::Work,
            ..
        })
    ));
}

#[test]
fn atx_heading_preserves_unicode_whitespace() {
    let parser = parser();

    for (source, expected) in [
        ("# \u{3000}title", "<h1>\u{3000}title</h1>\n"),
        ("# title\u{3000}", "<h1>title\u{3000}</h1>\n"),
        ("# title\u{3000} ###", "<h1>title\u{3000}</h1>\n"),
        ("# title ###\u{3000}", "<h1>title ###\u{3000}</h1>\n"),
    ] {
        let document = parser.parse(source).unwrap();

        assert_eq!(html::render(document.children()), expected);
    }
}

#[test]
fn closing_fences_only_ignore_ascii_spaces_and_tabs() {
    let parser = parser();

    for marker in ["```", "~~~"] {
        for whitespace in ["\u{3000}", "\u{a0}"] {
            let source = format!("{marker}text\nbefore\n{marker}{whitespace}\nafter\n");
            let document = parser.parse(&source).unwrap();

            let block = document
                .children()
                .next()
                .unwrap()
                .payload::<markdown_commonmark_contracts::CodeBlock>()
                .unwrap();

            assert_eq!(
                block.literal,
                format!("before\n{marker}{whitespace}\nafter\n")
            );

            assert_eq!(document.children().count(), 1);
        }

        for whitespace in [" ", "\t", " \t"] {
            let source = format!("{marker}text\nbefore\n{marker}{whitespace}\nafter\n");
            let document = parser.parse(&source).unwrap();

            let block = document
                .children()
                .next()
                .unwrap()
                .payload::<markdown_commonmark_contracts::CodeBlock>()
                .unwrap();

            assert_eq!(block.literal, "before\n");
            assert_eq!(document.children().count(), 2);
        }
    }
}

#[test]
fn code_info_is_decoded_once_before_rendering() {
    let source = "```a\\+b&amp;amp; extra\nbody\n```";
    let document = parser().parse(source).unwrap();

    let code = document
        .children()
        .next()
        .unwrap()
        .payload::<markdown_commonmark_contracts::CodeBlock>()
        .unwrap();

    assert_eq!(code.info, "a+b&amp; extra");
    assert_eq!(document.source(), source);

    assert_eq!(
        html::render(document.children()),
        "<pre><code class=\"language-a+b&amp;amp;\">body\n</code></pre>\n"
    );
}

#[test]
fn code_padding_is_normalized_only_in_the_payload() {
    let parser = parser();

    for (raw, expected) in [
        ("\n猫\n犬 ", "猫 犬"),
        (" \n ", "   "),
        ("\n", " "),
        (" \t ", "\t"),
        ("  猫  ", " 猫 "),
    ] {
        let source = format!("``{raw}``");
        let parsed = parser.parse_inline_with_syntax(&source).unwrap();
        let node = parsed.document().children().next().unwrap();
        let code = node
            .payload::<markdown_commonmark_contracts::InlineCode>()
            .unwrap();

        assert_eq!(code.literal, expected);
        let syntax = parsed.syntax_for(node).unwrap();
        let [content] = syntax.content.as_slice() else {
            panic!("expected one content span");
        };

        assert_eq!(&source[content.start..content.end], raw);
        assert_eq!(syntax.markers.len(), 2);
    }
}
