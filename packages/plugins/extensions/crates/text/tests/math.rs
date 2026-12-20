use markdown_ast::{DocumentBuilder, NodeInput, Span};
use markdown_extensions_contracts::{BlockMath, InlineMath};
use markdown_extensions_text::math::{self, Options, Style};
use markdown_renderer::RenderPlugin;
use markdown_renderer::RenderPresetBuilder;
use markdown_renderer::Renderer;

fn renderer(plugin: &RenderPlugin) -> Renderer {
    let mut builder = RenderPresetBuilder::new();
    builder.add(plugin).unwrap();
    Renderer::new(&builder.build().unwrap())
}

fn document() -> markdown_ast::Document {
    DocumentBuilder::from_nodes(
        String::new(),
        vec![
            NodeInput::leaf(Span { start: 0, end: 0 }, InlineMath { tex: "x".into() }),
            NodeInput::leaf(Span { start: 0, end: 0 }, BlockMath { tex: "y".into() }),
        ],
    )
    .finish()
    .unwrap()
}

#[test]
fn options_select_plain_or_delimited_tex() {
    assert_eq!(
        renderer(&math::plugin()).render(&document()).unwrap(),
        "xy\n"
    );

    assert_eq!(
        renderer(&math::plugin_with_options(Options {
            style: Style::DelimitedTex,
        }))
        .render(&document())
        .unwrap(),
        "$x$$$y$$\n"
    );
}
