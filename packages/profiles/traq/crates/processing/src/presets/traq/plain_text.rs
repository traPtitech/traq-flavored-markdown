use super::labels::Labels;
use crate::Result;
use crate::links::TraqUrlClassifier;
use crate::rendering::{PlainTextRendererOptions, SpoilerPolicy};
use markdown_commonmark_contracts::{Link, LinkForm};
use markdown_renderer::RenderPreset;
use markdown_renderer::RenderPresetBuilder;
use markdown_traq_contracts::{Embedding, Spoiler};
use std::sync::Arc;
use traq_markdown_features::{TextFeature, TextOptions, TextProfile};

/// Build editable plain-text rules. An empty origin leaves URLs as text.
/// Block separators are retained; single-line formatting belongs to the caller.
pub fn builder(origin: &str) -> Result<RenderPresetBuilder> {
    configured_builder(PlainTextRendererOptions {
        origin: origin.into(),
        ..Default::default()
    })
}

pub(crate) fn configured_builder(config: PlainTextRendererOptions) -> Result<RenderPresetBuilder> {
    let labels = Arc::new(Labels {
        attachment: config.attachment_label,
        citation: config.citation_label,
    });

    let options = TextOptions::traq();
    let mut builder = RenderPresetBuilder::new();

    for feature in TextProfile::Traq.features() {
        let mut plugin = feature.plugin(options);

        match feature {
            TextFeature::Core => {
                let links = TraqUrlClassifier::new(&config.origin)?;
                let labels = Arc::clone(&labels);

                plugin.replace::<Link>(move |link, nodes, ctx, output| {
                    if link.form != LinkForm::Explicit
                        && let Some(target) = links.classify_link(link)
                    {
                        return output.push(labels.for_target(&target));
                    }

                    options.explicit_links.render(link, nodes, ctx, output)
                })?;
            }

            TextFeature::References => {
                let labels = Arc::clone(&labels);

                plugin.replace::<Embedding>(move |embedding, _, _, output| {
                    if embedding.id.canonical().is_none() {
                        return output.push(&embedding.literal);
                    }

                    output.push(labels.for_embedding(embedding.kind))
                })?;
            }

            TextFeature::Spoiler if config.spoilers == SpoilerPolicy::Reveal => {
                plugin.replace::<Spoiler>(|_, nodes, ctx, output| ctx.children(nodes, output))?;
            }

            _ => {}
        }

        builder.add(&plugin)?;
    }

    Ok(builder)
}

pub fn preset(origin: &str) -> Result<RenderPreset> {
    Ok(builder(origin)?.build()?)
}
