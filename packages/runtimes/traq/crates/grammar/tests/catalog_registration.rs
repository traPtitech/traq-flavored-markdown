use markdown_definitions::PluginDeclaration as Declaration;
use markdown_parser::NodeData;
use markdown_parser::NodeRole;
use markdown_parser::SyntaxPlugin;
use markdown_parser::grammar::RuleId;
use markdown_parser::rules::block::{BlockRule, BlockStart};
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
fn repeated_plugin_registration_reuses_the_same_id() {
    let mut catalog = CatalogBuilder::new();
    let plugin = SyntaxPlugin::new(&Declaration::new("text"));
    let id = catalog.plugin(&plugin);

    assert_eq!(catalog.plugin(&plugin), id);
    assert_eq!(catalog.build().unwrap().describe().plugins.len(), 1);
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

    let mut order = RuleOrder::default();
    order
        .block()
        .append([
            RuleId::new("custom/core", "paragraph"),
            RuleId::new("custom/extra", "heading"),
        ])
        .unwrap();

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
