use markdown_renderer::{RenderPlugin, Result};
use markdown_traq_contracts::{Embedding, Reference};
use std::sync::LazyLock;

pub fn plugin() -> RenderPlugin {
    static PLUGIN: LazyLock<RenderPlugin> =
        LazyLock::new(|| build().expect("valid references text plugin"));

    PLUGIN.clone()
}

fn build() -> Result<RenderPlugin> {
    let mut references = RenderPlugin::new(&markdown_traq_contracts::declarations().references);

    references.on::<Reference>(|reference, _, _, output| output.push(&reference.label))?;

    // Attachment presentation is selected by the product preset.
    references.on::<Embedding>(|embedding, _, _, output| output.push(&embedding.literal))?;

    Ok(references)
}
