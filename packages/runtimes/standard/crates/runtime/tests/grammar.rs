use markdown_commonmark_contracts::{HtmlInline, Link};
use markdown_extensions_contracts::{InlineMath, Mark, Strikethrough, Table};
use markdown_grammar::GrammarCatalog;
use markdown_parser::{Document, NodeData};
use markdown_standard_runtime::{
    Error, GrammarConfigurationError, Output, Plugin, Runtime, ast, catalog, commonmark, minimal,
    plugins,
};
use std::cell::Cell;

const SAMPLE: &str =
    "text <b>html</b> $x$ ==mark== ~~old~~ example.com\n\n| head |\n| --- |\n| body |";

fn contains<T: NodeData>(document: &Document) -> bool {
    document.nodes().any(|node| node.payload::<T>().is_some())
}

#[test]
fn commonmark_matches_the_native_profile() {
    let runtime = Runtime::new();
    let selection = commonmark();
    let builder = selection.builder(catalog()).unwrap();
    let preset = markdown_commonmark_features::builder();
    assert_eq!(builder.describe().unwrap(), preset.describe().unwrap());

    let compiled = runtime.compile(&selection).unwrap();
    let parser = compiled.with_output(ast()).unwrap();
    let document = parser.parse(SAMPLE).unwrap();
    let expected = markdown_commonmark_features::parser()
        .parse(SAMPLE)
        .unwrap();

    assert_eq!(document, expected);
    assert!(contains::<HtmlInline>(&document));
    assert!(!contains::<InlineMath>(&document));
    assert!(!contains::<Mark>(&document));
    assert!(!contains::<Strikethrough>(&document));
    assert!(!contains::<Table>(&document));
    assert!(!contains::<Link>(&document));
}

#[test]
fn minimal_can_select_extensions_without_changing_commonmark() {
    let runtime = Runtime::new();
    let base = minimal();
    assert!(base.plugins().eq([plugins::commonmark::core()]));
    assert_eq!(base.order(), "standard");

    let math = plugins::extensions::math();
    let compiled = runtime.compile(&base.with(math)).unwrap();
    let custom = compiled.with_output(ast()).unwrap();
    assert!(contains::<InlineMath>(&custom.parse_inline("$x$").unwrap()));

    let full = commonmark();
    assert!(runtime.compile(&full.with(math)).is_err());
    assert!(
        runtime
            .compile(&full.with_order(base.order()).unwrap().with(math))
            .is_ok()
    );
    assert_eq!(full.order(), "commonmark");
}

#[test]
fn standard_order_supports_all_extensions_without_html() {
    let runtime = Runtime::new();
    let grammar = minimal()
        .with(plugins::extensions::linkify())
        .with(plugins::extensions::mark())
        .with(plugins::extensions::math())
        .with(plugins::extensions::strikethrough())
        .with(plugins::extensions::table());

    let compiled = runtime.compile(&grammar).unwrap();
    let parser = compiled.with_output(ast()).unwrap();
    let document = parser.parse(SAMPLE).unwrap();

    assert!(!contains::<HtmlInline>(&document));
    assert!(contains::<InlineMath>(&document));
    assert!(contains::<Mark>(&document));
    assert!(contains::<Strikethrough>(&document));
    assert!(contains::<Table>(&document));
    assert!(contains::<Link>(&document));
}

#[test]
fn selecting_math_only_preserves_inline_syntax() {
    let runtime = Runtime::new();
    let grammar = minimal().with(plugins::extensions::math());
    let compiled = runtime.compile(&grammar).unwrap();
    let parser = compiled.with_output(ast().with_syntax()).unwrap();
    let document = parser.parse_inline("$x$ ==mark== example.com").unwrap();
    let math = document.first_child().unwrap();

    assert_eq!(math.payload::<InlineMath>().unwrap().tex, "x");
    assert_eq!(document.syntax_for(math).unwrap().markers.len(), 2);
    assert!(!contains::<Mark>(&document));
    assert!(!contains::<Link>(&document));
}

#[test]
fn catalog_rejects_unknown_orders_and_plugins() {
    let runtime = Runtime::new();
    let metadata = GrammarCatalog::from(catalog());
    assert_eq!(metadata.orders, ["commonmark", "standard"]);
    assert_eq!(
        metadata.plugin_exports.len(),
        commonmark().plugins().len() + 5
    );

    let unknown_order = minimal().with_order("other").unwrap();
    assert!(matches!(
        runtime.compile(&unknown_order),
        Err(GrammarConfigurationError::Order(name)) if name == "other"
    ));

    let unknown_plugin = minimal().with(Plugin::new("other/plugin").unwrap());
    assert!(matches!(
        runtime.compile(&unknown_plugin),
        Err(GrammarConfigurationError::Selection { index: 1, .. })
    ));
}

#[test]
fn typed_outputs_share_the_commonmark_document() {
    let runtime = Runtime::new();
    let compiled = runtime.compile(&commonmark()).unwrap();
    let parser = compiled.with_output((ast(), ast().with_syntax())).unwrap();
    let (document, syntax) = parser.parse_inline("**hello**").unwrap();
    let strong = document.first_child().unwrap();

    assert!(syntax.contains(strong));
    assert_eq!(syntax.syntax_for(strong).unwrap().markers.len(), 2);
    assert!(syntax.detached_markers().is_empty());

    let processor = runtime.prepare(ast()).unwrap();
    let processed = processor.process(&document).unwrap();
    assert!(processed.contains(strong));
}

#[test]
fn processing_checks_syntax_before_callbacks_and_reuses_the_input_tree() {
    let runtime = Runtime::new();
    let calls = Cell::new(0);
    let count = ast().map(|document| {
        calls.set(calls.get() + 1);
        document.node_count()
    });

    let processor = runtime.prepare((count, ast().with_syntax())).unwrap();
    let compiled = runtime.compile(&commonmark()).unwrap();
    let parser = compiled.with_output((ast(), ast().with_syntax())).unwrap();
    let (plain, syntax) = parser.parse_inline("**hello**").unwrap();

    assert!(matches!(
        processor.process(&plain),
        Err(Error::MissingSyntax)
    ));
    assert_eq!(calls.get(), 0);

    let (count, processed) = processor.process(&syntax).unwrap();
    let strong = plain.first_child().unwrap();
    assert_eq!(calls.get(), 1);
    assert_eq!(count, plain.node_count());
    assert_eq!(processed.syntax_for(strong).unwrap().markers.len(), 2);
}
