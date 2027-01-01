use markdown_renderer::{RenderPlugin, Result};
use markdown_traq_contracts::Spoiler;
use std::sync::LazyLock;

pub fn plugin() -> RenderPlugin {
    static PLUGIN: LazyLock<RenderPlugin> =
        LazyLock::new(|| build().expect("valid spoiler text plugin"));

    PLUGIN.clone()
}

fn build() -> Result<RenderPlugin> {
    let mut spoiler = RenderPlugin::new(&markdown_traq_contracts::declarations().spoiler);

    spoiler.on::<Spoiler>(|_, nodes, context, output| {
        let content = context.capture_children(nodes)?;

        for ch in content.chars() {
            output.push(match ch {
                '\r' => "\r",
                '\n' => "\n",
                _ => "█",
            })?;
        }

        Ok(())
    })?;

    Ok(spoiler)
}
