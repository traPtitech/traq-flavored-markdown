use traq_markdown::{
    Runtime, ast, commonmark, minimal,
    nodes::{
        commonmark::{HtmlInline, Strong, Text},
        traq::Spoiler,
    },
    plugins::{commonmark as syntax, extensions, traq},
    v1,
};

#[test]
fn portable_grammars_select_their_own_rule_order() {
    let runtime = Runtime::new();
    let base = minimal();
    let full = commonmark();
    let standard = v1();

    assert!(base.plugins().eq([syntax::core()]));
    assert_eq!(base.order(), standard.order());
    assert_eq!(full.order(), "commonmark");

    let parser = runtime.compile(&base).unwrap().with_output(ast()).unwrap();
    let nested = base
        .with(syntax::emphasis())
        .with(traq::spoiler(traq::SpoilerOptions {
            delimiter: Some(traq::SpoilerDelimiter::Bang),
        }));

    let custom = runtime
        .compile(&nested)
        .unwrap()
        .with_output(ast())
        .unwrap();

    let source = "!!**hidden**!!";
    let text = parser.parse_inline(source).unwrap();
    assert_eq!(
        text.first_child().unwrap().payload::<Text>().unwrap().value,
        source
    );

    let parsed = custom.parse_inline(source).unwrap();
    let spoiler = parsed.first_child().unwrap();
    assert!(spoiler.payload::<Spoiler>().is_some());
    assert!(spoiler.first_child().unwrap().payload::<Strong>().is_some());

    let html = runtime
        .compile(&full)
        .unwrap()
        .with_output(ast())
        .unwrap()
        .parse_inline("<b>")
        .unwrap();

    assert!(
        html.first_child()
            .unwrap()
            .payload::<HtmlInline>()
            .is_some()
    );
    assert!(runtime.compile(&full.with(extensions::math())).is_err());
    assert_eq!(
        standard
            .without(extensions::math())
            .with(extensions::math()),
        standard
    );
}
