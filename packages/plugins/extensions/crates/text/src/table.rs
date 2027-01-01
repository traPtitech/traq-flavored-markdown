use markdown_ast::Children;
use markdown_extensions_contracts::{Cell, HeaderRow, Row, Table};
use markdown_renderer::{Context, Output, RenderPlugin, Result};
use std::sync::LazyLock;

fn row<T>(
    _: &T,
    nodes: Children<'_>,
    context: &Context<'_>,
    output: &mut Output<'_>,
) -> Result<()> {
    for (index, node) in nodes.enumerate() {
        if index > 0 {
            output.push(" | ")?;
        }

        context.node(node, output)?;
    }

    output.push("\n")
}

pub fn plugin() -> RenderPlugin {
    static PLUGIN: LazyLock<RenderPlugin> =
        LazyLock::new(|| build().expect("valid table text plugin"));

    PLUGIN.clone()
}

fn build() -> Result<RenderPlugin> {
    let mut table = RenderPlugin::new(&markdown_extensions_contracts::declarations().table);

    table.transparent::<Table>()?;
    table.transparent::<Cell>()?;

    table.on::<HeaderRow>(row)?;
    table.on::<Row>(row)?;

    Ok(table)
}
