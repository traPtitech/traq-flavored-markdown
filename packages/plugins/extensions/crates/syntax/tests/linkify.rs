use markdown_commonmark_contracts::{Link, LinkDestinationKind, LinkForm, Text};
use markdown_extensions_syntax::linkify::Syntax;
use markdown_parser::{GrammarBuilder, ParseError, ParseLimits, ParseResource, Parser};

fn parser() -> Parser {
    let commonmark = markdown_commonmark_syntax::Syntax::new();
    let linkify = Syntax::with_bare_domains(&["co", "com"]);
    let mut builder = GrammarBuilder::new();
    commonmark.register(&mut builder).unwrap();
    builder.add(&linkify.plugin).unwrap();
    builder.build_parser().unwrap()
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

#[test]
fn linkify_preserves_source_spans_and_prefers_the_complete_tld() {
    use LinkDestinationKind::{Absolute, BareDomain, SchemeRelative};
    use LinkForm::{Autolink, Linkify};

    let parser = parser();

    for (written, label, form, kind) in [
        (
            "https://example.com",
            "https://example.com",
            Linkify,
            Absolute,
        ),
        ("<//Example.COM>", "//Example.COM", Autolink, SchemeRelative),
        ("Example.COM", "Example.COM", Linkify, BareDomain),
    ] {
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

        if form == Autolink {
            let syntax = parsed.syntax_for(node).unwrap();
            assert_eq!(syntax.content, [text.span()]);

            let markers = syntax
                .markers
                .iter()
                .flat_map(|marker| marker.spans())
                .map(|span| &source[span.start..span.end])
                .collect::<Vec<_>>();

            assert_eq!(markers, ["<", ">"]);
        }
    }
}
