use markdown_commonmark_contracts::{HtmlBlock, HtmlInline};
use markdown_renderer::{RenderPlugin, Result};
use std::sync::LazyLock;

pub fn plugin() -> RenderPlugin {
    static PLUGIN: LazyLock<RenderPlugin> =
        LazyLock::new(|| build().expect("valid HTML text plugin"));

    PLUGIN.clone()
}

fn build() -> Result<RenderPlugin> {
    let mut plugin = RenderPlugin::new(&markdown_commonmark_contracts::declarations().html);
    plugin.on::<HtmlInline>(|html, _, _, output| output.push(&html.literal))?;

    plugin.on::<HtmlBlock>(|html, _, _, output| {
        output.push(&html.literal)?;
        output.push("\n")
    })?;

    Ok(plugin)
}
