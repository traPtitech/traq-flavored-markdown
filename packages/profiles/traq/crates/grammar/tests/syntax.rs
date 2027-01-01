use markdown_commonmark_contracts::{CodeBlock, Heading, Image, InlineCode, ListItem, Strong};
use markdown_parser::{
    NodeData, Span,
    syntax::{MarkerKind, ParsedSyntax, SourceSyntax, SyntaxMarker},
};
use traq_markdown_grammar::Preset;

fn find<T: NodeData>(parsed: &ParsedSyntax) -> SourceSyntax {
    let node = parsed
        .document()
        .nodes()
        .find(|node| node.payload::<T>().is_some())
        .expect("node");

    parsed.syntax_for(node).expect("source facts").clone()
}

fn slices<'a>(source: &'a str, spans: &[Span]) -> Vec<&'a str> {
    spans
        .iter()
        .map(|span| &source[span.start..span.end])
        .collect()
}

#[test]
fn source_capture_preserves_the_ast_and_exact_marker_pairing() {
    let parser = Preset::TraqV1.parser();

    for source in [
        "***a***",
        "> 😀 **a\r\n> b**",
        "\\*literal* **unfinished `**code**`",
        "[**label**](https://example.com/a_(b))",
        "| **a** |\n| --- |\n| b\\|c |",
    ] {
        let parsed = parser.parse_with_syntax(source).unwrap();

        assert_eq!(parsed.document(), &parser.parse(source).unwrap());
    }

    let source = "> 😀 **a\r\n> b**";
    let parsed = parser.parse_with_syntax(source).unwrap();
    let facts = find::<Strong>(&parsed);

    assert_eq!(slices(source, &facts.content), ["a\r\n", "b"]);

    assert_eq!(
        facts
            .markers
            .iter()
            .map(|marker| match marker {
                SyntaxMarker::Marker { kind, .. } => *kind,
                SyntaxMarker::Prefix { .. } => panic!("unexpected prefix"),
            })
            .collect::<Vec<_>>(),
        [MarkerKind::Open, MarkerKind::Close]
    );

    assert_eq!(
        facts
            .markers
            .iter()
            .flat_map(|marker| slices(source, marker.spans()))
            .collect::<Vec<_>>(),
        ["**", "**"]
    );

    let source = "`` a ` b ``";
    let parsed = parser.parse_inline_with_syntax(source).unwrap();
    let facts = find::<InlineCode>(&parsed);

    assert_eq!(slices(source, &facts.content), [" a ` b "]);

    assert_eq!(
        parsed
            .document()
            .children()
            .next()
            .unwrap()
            .payload::<InlineCode>()
            .unwrap()
            .literal,
        "a ` b"
    );
}

#[test]
fn block_syntax_retains_closed_unclosed_and_indented_code_sources() {
    let parser = Preset::TraqV1.parser();

    for (source, content, close) in [
        ("> ```rs\r\n> x\r\n> ```", vec!["x\r\n"], true),
        ("```rs\nx", vec!["x"], false),
        ("    x\n    y", vec!["x\n", "y"], false),
    ] {
        let parsed = parser.parse_with_syntax(source).unwrap();
        let facts = find::<CodeBlock>(&parsed);

        assert_eq!(slices(source, &facts.content), content);

        assert_eq!(
            facts.markers.iter().any(|marker| matches!(
                marker,
                SyntaxMarker::Marker {
                    kind: MarkerKind::Close,
                    ..
                }
            )),
            close
        );
    }

    for (source, content, marker) in [
        ("## title ##", "title", "## "),
        ("title\n---", "title", "---"),
    ] {
        let parsed = parser.parse_with_syntax(source).unwrap();
        let facts = find::<Heading>(&parsed);

        assert_eq!(slices(source, &facts.content), [content]);
        assert_eq!(slices(source, facts.markers[0].spans()), [marker]);
    }
}

#[test]
fn reference_definitions_and_partial_tab_prefixes_keep_their_source_facts() {
    let parser = Preset::TraqV1.parser();
    let source = "![alt][asset]\n\n[asset]: https://example.com/image.png";
    let parsed = parser.parse_with_syntax(source).unwrap();
    let image = find::<Image>(&parsed);

    assert_eq!(slices(source, &image.content), ["alt"]);
    assert_eq!(parsed.detached().len(), 1);
    assert!(matches!(
        parsed.detached()[0],
        SyntaxMarker::Marker {
            kind: MarkerKind::Definition,
            ..
        }
    ));

    assert_eq!(
        slices(source, parsed.detached()[0].spans()),
        ["[asset]: https://example.com/image.png"]
    );

    let source = "- a\n\t**b**";
    let parsed = parser.parse_with_syntax(source).unwrap();
    let item = find::<ListItem>(&parsed);

    let prefixes: Vec<_> = item
        .markers
        .iter()
        .filter_map(|marker| match marker {
            SyntaxMarker::Prefix { spans, columns, .. } => Some((spans, *columns)),
            SyntaxMarker::Marker { .. } => None,
        })
        .collect();

    assert_eq!(prefixes.len(), 2);
    assert_eq!(slices(source, prefixes[1].0), ["\t"]);
    assert_eq!(prefixes[1].1, 2);

    let strong = find::<Strong>(&parsed);

    assert_eq!(slices(source, &strong.content), ["b"]);
}

#[test]
fn invalid_external_source_facts_fail_without_changing_normal_parsing() {
    use markdown_definitions::PluginDeclaration;

    use markdown_parser::{
        ParseError, Parser, SyntaxPlugin,
        rules::inline::{InlineMatch, InlineRule},
    };

    let mut plugin = SyntaxPlugin::new(&PluginDeclaration::new("invalid-source"));

    plugin.add(InlineRule::new(b"^", |input, _| {
        Ok(Some(InlineMatch::leaf_with_syntax(
            input.position + 1,
            markdown_commonmark_contracts::Text { value: "^".into() }.into(),
            Some(SourceSyntax {
                content: vec![Span { start: 0, end: 100 }],
                markers: vec![],
            }),
        )))
    }));

    let mut builder = Preset::TraqV1.builder();
    builder.add(&plugin).unwrap();
    let parser = Parser::new(&builder.build().unwrap());

    assert!(parser.parse("^").is_ok());

    assert!(matches!(
        parser.parse_with_syntax("^"),
        Err(ParseError::InvalidRuleOutput {
            phase: markdown_parser::ParsePhase::Inline,
            ..
        })
    ));

    assert!(parser.parse_with_syntax("after").is_ok());
}

#[test]
fn repeated_origin_scans_in_nested_emphasis_obey_the_work_limit() {
    use markdown_parser::{ParseError, ParseLimits, ParseResource};

    let source = format!(
        "{}{}{}",
        "*a ".repeat(40),
        "\0".repeat(3000),
        " z*".repeat(40)
    );

    assert!(
        Preset::TraqV1
            .parser()
            .parse_inline_with_syntax(&source)
            .is_ok()
    );

    let parser = Preset::TraqV1.parser().with_limits(ParseLimits {
        work: 75_000,
        ..ParseLimits::default()
    });

    assert!(parser.parse_inline(&source).is_ok());

    assert!(matches!(
        parser.parse_inline_with_syntax(&source),
        Err(ParseError::ResourceLimit {
            resource: ParseResource::Work,
            ..
        })
    ));
}

#[test]
fn syntax_belongs_to_its_document_even_if_node_ids_and_text_match() {
    let parser = Preset::TraqV1.parser();
    let parsed = parser.parse_inline_with_syntax("**a**").unwrap();
    let other = parser.parse_inline("**a**").unwrap();
    let node = parsed.document().first_child().unwrap();
    let foreign = other.first_child().unwrap();

    assert_eq!(node.id(), foreign.id());
    assert!(parsed.syntax_for(node).is_some());
    assert!(parsed.syntax_for(foreign).is_none());
}

#[test]
fn math_captures_the_authored_body_and_only_actual_closing_markers() {
    use markdown_extensions_contracts::BlockMath;
    let parser = Preset::TraqV1.parser();

    for (source, tex, markers) in [
        ("  $$x$$ \t", "x", vec!["  $$", "$$ \t"]),
        ("> $$a\r\n> b\t$$\r\n", "a\nb\t", vec!["$$", "$$\r\n"]),
        ("$$a\nb", "a\nb\n", vec!["$$"]),
    ] {
        let parsed = parser.parse_with_syntax(source).unwrap();
        assert_eq!(parsed.document(), &parser.parse(source).unwrap());

        let math = parsed
            .document()
            .nodes()
            .find_map(|node| node.payload::<BlockMath>())
            .unwrap();
        assert_eq!(math.tex, tex, "{source:?}");

        let facts = find::<BlockMath>(&parsed);

        assert_eq!(
            facts
                .markers
                .iter()
                .flat_map(|marker| slices(source, marker.spans()))
                .collect::<Vec<_>>(),
            markers,
            "{source:?}"
        );

        let body = slices(source, &facts.content)
            .concat()
            .replace("\r\n", "\n");
        assert_eq!(body, tex.strip_suffix('\n').unwrap_or(tex));
    }
}

#[test]
fn multiline_blocks_spend_work_looking_for_their_terminators() {
    use markdown_parser::{ParseError, ParseLimits, ParseResource};

    for marker in ["~~~", "$$"] {
        let source = format!("{marker}\n{}", "a".repeat(4096));
        let parser = Preset::TraqV1.parser().with_limits(ParseLimits {
            work: source.len() + 100,
            ..ParseLimits::default()
        });

        assert!(matches!(
            parser.parse(&source),
            Err(ParseError::ResourceLimit {
                resource: ParseResource::Work,
                ..
            })
        ));
    }
}
