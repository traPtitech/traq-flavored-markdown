use markdown_definitions::PluginDeclaration as Declaration;
use markdown_parser::GrammarBuilder;
use markdown_parser::NodeData;
use markdown_parser::NodeRole;
use markdown_parser::Parser;
use markdown_parser::SyntaxPlugin;
use markdown_parser::grammar::RuleId;
use markdown_parser::rules::block::{BlockRule, BlockStart};
use std::sync::{
    Arc,
    atomic::{AtomicUsize, Ordering},
};
use traq_markdown_grammar::bindings::CatalogBuilder;

#[derive(Debug, Clone, PartialEq)]
struct Text(String);

impl NodeData for Text {
    fn structure() -> &'static markdown_ast::NodeStructure {
        const { &markdown_ast::NodeStructure::any(NodeRole::Inline) }
    }

    fn payload_bytes(&self) -> usize {
        self.0.len()
    }
}

fn line_fallback() -> BlockRule {
    BlockRule::fallback(|input, _| {
        input
            .leaf(input.start + 1, Text(input.current().into()).into())
            .map(BlockStart::Complete)
    })
}

#[test]
fn registration_is_atomic_and_does_not_invoke_the_text_provider() {
    let calls = Arc::new(AtomicUsize::new(0));
    let count = calls.clone();
    let mut plugin = SyntaxPlugin::new(&Declaration::new("text"));

    plugin.text(move |value| {
        count.fetch_add(1, Ordering::Relaxed);
        Text(value)
    });

    let mut catalog = CatalogBuilder::new();
    let index = catalog.plugin(&plugin);

    assert_eq!(catalog.plugin(&plugin), index);
    assert!(catalog.preset(&GrammarBuilder::new()).is_err());

    let mut builder = GrammarBuilder::new();
    builder.add(&plugin).unwrap();
    assert!(catalog.preset(&builder).is_err());

    let mut blocks = SyntaxPlugin::new(&Declaration::new("blocks"));
    blocks.add(line_fallback());
    builder.add(&blocks).unwrap();

    catalog.preset(&builder).unwrap();

    let mut expected = CatalogBuilder::new();
    expected.preset(&builder).unwrap();

    assert_eq!(calls.load(Ordering::Relaxed), 0);
    let grammar = builder.build().unwrap();

    let mut other = SyntaxPlugin::new(&Declaration::new("another"));
    other.text(Text);
    builder.add(&other).unwrap();
    assert!(catalog.preset(&builder).is_err());

    assert_eq!(
        catalog.build().unwrap().describe(),
        expected.build().unwrap().describe()
    );

    assert_eq!(calls.load(Ordering::Relaxed), 0);

    let doc = Parser::new(&grammar).parse_inline("hello").unwrap();

    assert_eq!(calls.load(Ordering::Relaxed), 1);

    assert_eq!(
        doc.children().next().unwrap().payload::<Text>(),
        Some(&Text("hello".into()))
    );
}

#[test]
fn recipe_checks_the_fallback_against_the_selected_block_rules() {
    use markdown_parser::{BuildError, ParsePhase};
    use traq_markdown_grammar::bindings::{
        GrammarConfiguration, GrammarConfigurationError, PluginSelection, RuleOrder,
    };

    let mut core = SyntaxPlugin::new(&Declaration::new("core"));
    core.text(Text);
    core.add(line_fallback().identified_by(RuleId::new("custom/core", "paragraph")));

    let mut extra = SyntaxPlugin::new(&Declaration::new("extra"));
    extra
        .add(BlockRule::new(|_, _| Ok(None)).identified_by(RuleId::new("custom/extra", "heading")));

    let mut builder = CatalogBuilder::new();
    builder.export_plugin("custom", "core", &core).unwrap();
    builder.export_plugin("custom", "extra", &extra).unwrap();

    let order = RuleOrder {
        block: vec![
            "custom/core/paragraph".into(),
            "custom/extra/heading".into(),
        ],
        inline: vec![],
        text: vec![],
    };

    builder.register_order("custom", order).unwrap();
    let catalog = builder.build().unwrap();

    let mut recipe = GrammarConfiguration {
        order: "custom".into(),
        plugins: vec![PluginSelection {
            plugin: "custom/core".into(),
            variant: None,
        }],
    };

    assert!(recipe.compile(&catalog).is_ok());

    recipe.plugins.push(PluginSelection {
        plugin: "custom/extra".into(),
        variant: None,
    });

    assert!(matches!(
        recipe.builder(&catalog),
        Err(GrammarConfigurationError::Build(
            BuildError::PrecedenceCycle {
                phase: ParsePhase::Block,
            }
        ))
    ));
}
