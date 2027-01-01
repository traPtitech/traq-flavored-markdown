use markdown_commonmark_contracts::{Link, LinkDestinationKind, LinkForm, Text};
use markdown_extensions_syntax::linkify::{self, TldPattern};
use markdown_parser::{GrammarBuilder, ParseError, ParseLimits, ParseResource, Parser};

fn commonmark() -> GrammarBuilder {
    let commonmark = markdown_commonmark_syntax::Syntax::new();
    let mut builder = GrammarBuilder::new();
    commonmark.register(&mut builder).unwrap();
    builder
}

fn parser() -> Parser {
    let mut builder = commonmark();
    let linkify = linkify::with_tld_pattern(TldPattern::from_tlds(["co", "com"]));
    builder.add(&linkify).unwrap();
    builder.build_parser().unwrap()
}

fn assert_literal(parser: &Parser, source: &str) {
    let parsed = parser.parse_inline_with_syntax(source).unwrap();
    let mut nodes = parsed.document().children();
    let node = nodes.next().unwrap();

    assert_eq!(
        node.payload::<Text>().map(|text| text.value.as_str()),
        Some(source),
        "{source:?}"
    );
    assert_eq!(&source[node.span().start..node.span().end], source);
    assert!(nodes.next().is_none());
    assert!(
        parsed
            .syntax_for(node)
            .is_none_or(|syntax| syntax.markers.is_empty())
    );
}

#[test]
fn rejected_angle_autolinks_remain_literal_in_both_grammars() {
    let commonmark = commonmark().build_parser().unwrap();
    let linkify = parser();

    for source in ["<>", "<a b>", "<a\tb>", "<a<b>", "<閉じない🍺"] {
        assert_literal(&commonmark, source);
        assert_literal(&linkify, source);
    }
}

#[test]
fn email_separators_do_not_trigger_path_lookahead() {
    let source = "a@a.com/:".repeat(700);
    let document = parser().parse_inline(&source).unwrap();

    assert_eq!(
        document
            .children()
            .filter_map(|node| node.payload::<Link>())
            .filter(|link| link.destination.kind == LinkDestinationKind::Email)
            .count(),
        700
    );
}

#[test]
fn repeated_urls_stop_scanning_at_each_path_boundary() {
    let parser = parser();

    for written in ["a.com/x｜", "https://a.com/x｜"] {
        let source = written.repeat(700);
        let document = parser.parse_inline(&source).unwrap();

        assert_eq!(
            document
                .children()
                .filter_map(|node| node.payload::<Link>())
                .filter(|link| link.destination.url == "https://a.com/x")
                .count(),
            700
        );
    }
}

#[test]
fn unclosed_bare_url_paths_charge_the_discarded_lookahead() {
    let source = "a.com/x(".repeat(200);
    let parser = parser().with_limits(ParseLimits {
        work: source.len() * 32,
        ..ParseLimits::default()
    });

    assert!(matches!(
        parser.parse_inline(&source),
        Err(ParseError::ResourceLimit {
            resource: ParseResource::Work,
            ..
        })
    ));
}

fn assert_example_link(parser: &Parser, label: &str, form: LinkForm, kind: LinkDestinationKind) {
    use markdown_parser::syntax::{MarkerKind, SyntaxMarker};

    let written = match form {
        LinkForm::Autolink => format!("<{label}>"),
        _ => label.to_owned(),
    };

    let source = format!("前 {written}");
    let parsed = parser.parse_inline_with_syntax(&source).unwrap();
    let node = parsed.document().children().nth(1).unwrap();
    let link = node.payload::<Link>().unwrap();
    let text = node.children().next().unwrap();

    assert_eq!(link.form, form);
    assert_eq!(link.destination.kind, kind);
    assert_eq!(link.destination.url, "https://example.com");
    assert_eq!(text.payload::<Text>().unwrap().value, label);
    assert_eq!(&source[node.span().start..node.span().end], written);
    assert_eq!(&source[text.span().start..text.span().end], label);

    if form == LinkForm::Autolink {
        let syntax = parsed.syntax_for(node).unwrap();
        assert_eq!(syntax.content, [text.span()]);

        let marker = |kind, start| SyntaxMarker::Marker {
            kind,
            spans: vec![markdown_parser::Span {
                start,
                end: start + 1,
            }],
        };

        assert_eq!(
            syntax.markers,
            [
                marker(MarkerKind::Open, node.span().start),
                marker(MarkerKind::Close, node.span().end - 1),
            ]
        );
    }
}

#[test]
fn only_linkify_extends_angle_autolinks_to_bare_domains() {
    use LinkDestinationKind::{Absolute, BareDomain};
    use LinkForm::Autolink;

    let commonmark = commonmark().build_parser().unwrap();
    let linkify = parser();

    for parser in [&commonmark, &linkify] {
        assert_example_link(parser, "https://example.com", Autolink, Absolute);
    }

    assert_literal(&commonmark, "<example.com>");
    assert_example_link(&linkify, "example.com", Autolink, BareDomain);
}

#[test]
fn linkify_preserves_source_spans_and_prefers_the_complete_tld() {
    use LinkDestinationKind::{Absolute, BareDomain, SchemeRelative};
    use LinkForm::{Autolink, Linkify};

    let parser = parser();

    assert_example_link(&parser, "https://example.com", Linkify, Absolute);
    assert_example_link(&parser, "//Example.COM", Autolink, SchemeRelative);
    assert_example_link(&parser, "Example.COM", Linkify, BareDomain);
}

#[test]
fn scheme_and_port_boundaries_agree_across_linkify_paths() {
    let parser = parser();

    for source in [
        "xhttps://example.com",
        "+http://example.com",
        "a//example.com",
        "https://example.com:65536",
        "//example.com:65536",
        "<//example.com:65536>",
    ] {
        assert_literal(&parser, source);
    }

    for source in [
        "https://example.com:65535",
        "//example.com:65535",
        "example.com:65535",
        "<//example.com:65535>",
    ] {
        let document = parser.parse_inline(source).unwrap();
        let node = document.children().next().unwrap();
        let link = node.payload::<Link>().unwrap();

        assert_eq!(
            link.destination.url, "https://example.com:65535",
            "{source}"
        );
        assert_eq!(node.span().end, source.len());
    }
}

#[test]
fn commonmark_schemes_take_precedence_over_angle_domain_ports() {
    let commonmark = commonmark().build_parser().unwrap();

    for parser in [commonmark, parser()] {
        let source = "<example.com:65536>";
        let document = parser.parse_inline(source).unwrap();
        let node = document.children().next().unwrap();
        let link = node.payload::<Link>().unwrap();

        assert_eq!(link.destination.kind, LinkDestinationKind::Absolute);
        assert_eq!(link.destination.url, "example.com:65536");
    }
}
