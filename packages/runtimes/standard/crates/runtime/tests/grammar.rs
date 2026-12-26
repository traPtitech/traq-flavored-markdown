use markdown_commonmark_contracts::{HtmlInline, Link};
use markdown_extensions_contracts::{InlineMath, Mark, Strikethrough, Table};
use markdown_grammar::GrammarCatalog;
use markdown_parser::{Document, NodeData};
use markdown_standard_runtime::{
    ParseMode, ast, catalog, commonmark, compile, compile_json, grammar, minimal, parse,
    parse_with_syntax, parser, plugins,
};

const SAMPLE: &str =
    "text <b>html</b> $x$ ==mark== ~~old~~ example.com\n\n| head |\n| --- |\n| body |";

fn contains<T: NodeData>(document: &Document) -> bool {
    document.nodes().any(|node| node.payload::<T>().is_some())
}

#[test]
fn default_grammar_is_the_commonmark_profile() {
    let selection = commonmark();
    let builder = selection.builder(catalog()).unwrap();
    let preset = markdown_commonmark_features::builder();
    assert_eq!(builder.describe().unwrap(), preset.describe().unwrap());

    let request = serde_json::to_string(selection.configuration()).unwrap();
    let compiled = compile_json(&request).unwrap();
    let document = parser().parse(SAMPLE).unwrap();

    assert_eq!(
        parse(grammar(), SAMPLE, ParseMode::Document).unwrap(),
        document
    );
    assert_eq!(
        parse(&compiled, SAMPLE, ParseMode::Document).unwrap(),
        document
    );
    assert!(contains::<HtmlInline>(&document));
    assert!(!contains::<InlineMath>(&document));
    assert!(!contains::<Mark>(&document));
    assert!(!contains::<Strikethrough>(&document));
    assert!(!contains::<Table>(&document));
    assert!(!contains::<Link>(&document));
}

#[test]
fn minimal_can_select_extensions_without_changing_commonmark() {
    let base = minimal();
    assert!(base.plugins().eq([plugins::commonmark::core()]));
    assert_eq!(base.order(), "standard");

    let math = plugins::extensions::math();
    let custom = compile(&base.with(math))
        .unwrap()
        .with_output(ast())
        .unwrap();

    assert!(contains::<InlineMath>(&custom.parse_inline("$x$").unwrap()));

    let full = commonmark();
    assert!(compile(&full.with(math)).is_err());
    assert!(compile(&full.with_order(base.order()).with(math)).is_ok());
    assert_eq!(full.order(), "commonmark");
}

#[test]
fn standard_order_supports_all_extensions_without_html() {
    let request = r#"{
        "order": "standard",
        "plugins": [
            {"plugin": "extensions/linkify"},
            {"plugin": "extensions/mark"},
            {"plugin": "extensions/math"},
            {"plugin": "extensions/strikethrough"},
            {"plugin": "extensions/table"},
            {"plugin": "commonmark/core"}
        ]
    }"#;
    let grammar = compile_json(request).unwrap();
    let document = parse(&grammar, SAMPLE, ParseMode::Document).unwrap();

    assert!(!contains::<HtmlInline>(&document));
    assert!(contains::<InlineMath>(&document));
    assert!(contains::<Mark>(&document));
    assert!(contains::<Strikethrough>(&document));
    assert!(contains::<Table>(&document));
    assert!(contains::<Link>(&document));
}

#[test]
fn selecting_math_only_preserves_inline_syntax() {
    let request = r#"{
        "order": "standard",
        "plugins": [{"plugin": "commonmark/core"}, {"plugin": "extensions/math"}]
    }"#;
    let grammar = compile_json(request).unwrap();
    let parsed =
        parse_with_syntax(&grammar, "$x$ ==mark== example.com", ParseMode::Inline).unwrap();
    let document = parsed.document();
    let math = document.children().next().unwrap();

    assert_eq!(math.payload::<InlineMath>().unwrap().tex, "x");
    assert_eq!(parsed.syntax_for(math).unwrap().markers.len(), 2);
    assert!(!contains::<Mark>(document));
    assert!(!contains::<Link>(document));
}

#[test]
fn catalog_rejects_unknown_orders_and_plugins() {
    let metadata = GrammarCatalog::from(catalog());
    assert_eq!(metadata.orders, ["commonmark", "standard"]);
    assert_eq!(
        metadata.plugin_exports.len(),
        commonmark().plugins().len() + 5
    );

    let unknown_order = r#"{"order":"other","plugins":[{"plugin":"commonmark/core"}]}"#;
    let error = compile_json(unknown_order).unwrap_err();
    assert_eq!(error.path.as_deref(), Some("$.order"));

    let unknown_plugin = r#"{
        "order": "standard",
        "plugins": [{"plugin": "commonmark/core"}, {"plugin": "other/plugin"}]
    }"#;
    let error = compile_json(unknown_plugin).unwrap_err();
    assert_eq!(error.path.as_deref(), Some("$.plugins[1]"));
}

#[test]
fn typed_outputs_share_the_commonmark_document() {
    let compiled = compile(&commonmark()).unwrap();
    let parser = compiled.with_output((ast(), ast().with_syntax())).unwrap();
    let (document, syntax) = parser.parse_inline("**hello**").unwrap();
    let strong = document.first_child().unwrap();

    assert!(syntax.contains(strong));
    assert_eq!(syntax.syntax_for(strong).unwrap().markers.len(), 2);
    assert!(syntax.detached_markers().is_empty());
}
