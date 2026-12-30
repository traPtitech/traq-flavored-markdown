use markdown_renderer::{RenderPlugin, Result};
use markdown_traq_contracts::Stamp;
use std::sync::LazyLock;

pub fn plugin() -> RenderPlugin {
    static PLUGIN: LazyLock<RenderPlugin> =
        LazyLock::new(|| build().expect("valid stamp text plugin"));

    PLUGIN.clone()
}

fn build() -> Result<RenderPlugin> {
    let mut plugin = RenderPlugin::new(&markdown_traq_contracts::declarations().stamp);
    plugin.on::<Stamp>(|stamp, _, _, output| output.push(&stamp.literal))?;
    Ok(plugin)
}
