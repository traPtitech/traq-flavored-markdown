use markdown_parser::grammar::PluginDeclaration;
use markdown_parser::nodes::{WireTypeKey, node, payload};
use markdown_parser::rules::block::{BlockRule, BlockStart};
use markdown_parser::rules::inline::InlineRule;
use markdown_parser::{GrammarBuilder, NodeInput, SyntaxPlugin};
use markdown_syntax::delimiters::angle_autolink;

#[node(role = Inline)]
#[derive(Debug, Clone, PartialEq)]
struct Text(String);

#[payload]
#[derive(Debug, Clone, PartialEq)]
struct IssueNumber(u32);

#[node(role = Inline, child_type = Text, nonempty)]
#[derive(Debug, Clone, PartialEq, WireTypeKey)]
#[wire_type(key = "example.issue")]
struct Issue(IssueNumber);

#[test]
fn a_plugin_can_supply_its_own_angle_link_policy_and_node_types() {
    let mut plugin = SyntaxPlugin::new(&PluginDeclaration::new("issues"));
    plugin.text(Text);

    plugin.add(BlockRule::fallback(|input, _| {
        input
            .leaf(input.start + 1, Text(input.current().into()).into())
            .map(BlockStart::Complete)
    }));

    plugin.add(InlineRule::new(b"<", |input, budget| {
        angle_autolink(input, budget, |value, span| {
            let number = value.strip_prefix('#')?.parse().ok()?;
            let label = NodeInput::leaf(span, Text(value.into()));

            Some((Issue(IssueNumber(number)).into(), label))
        })
    }));

    let mut builder = GrammarBuilder::new();
    builder.add(&plugin).unwrap();
    let parser = builder.build_parser().unwrap();
    let document = parser.parse_inline("<#42> <example.com>").unwrap();
    let mut nodes = document.children();

    assert_eq!(Issue::wire_key(), "example.issue");
    assert_eq!(
        nodes.next().unwrap().payload::<Issue>(),
        Some(&Issue(IssueNumber(42)))
    );
    assert_eq!(
        nodes.next().unwrap().payload::<Text>().unwrap().0,
        " <example.com>"
    );
    assert!(nodes.next().is_none());
}
