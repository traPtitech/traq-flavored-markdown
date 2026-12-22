use markdown_commonmark_contracts::{HtmlInline, Link};
use markdown_extensions_contracts::{InlineMath, Mark, Strikethrough, Table};
use markdown_parser::{Document, NodeData};
use markdown_runtime_grammar::GrammarCatalog;
use markdown_standard_runtime::{
    ParseMode, catalog, compile, grammar, parse, parse_with_syntax, parser,
};

const SAMPLE: &str =
    "text <b>html</b> $x$ ==mark== ~~old~~ example.com\n\n| head |\n| --- |\n| body |";

fn contains<T: NodeData>(document: &Document) -> bool {
    document.nodes().any(|node| node.payload::<T>().is_some())
}

#[test]
fn default_grammar_is_the_commonmark_profile() {
    let request = serde_json::to_string(markdown_commonmark_features::recipe()).unwrap();
    let compiled = compile(&request).unwrap();
    let document = parser().parse(SAMPLE).unwrap();

    assert_eq!(compiled.describe(), grammar().describe());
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
    let grammar = compile(request).unwrap();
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
    let grammar = compile(request).unwrap();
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
    assert_eq!(metadata.plugin_exports.len(), 7);

    let unknown_order = r#"{"order":"other","plugins":[{"plugin":"commonmark/core"}]}"#;
    let error = compile(unknown_order).unwrap_err();
    assert_eq!(error.path.as_deref(), Some("$.order"));

    let unknown_plugin = r#"{
        "order": "standard",
        "plugins": [{"plugin": "commonmark/core"}, {"plugin": "other/plugin"}]
    }"#;
    let error = compile(unknown_plugin).unwrap_err();
    assert_eq!(error.path.as_deref(), Some("$.plugins[1]"));
}
