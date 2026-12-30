use super::labels::Labels;
use crate::Result;
use crate::links::TraqUrlClassifier;
use crate::rendering::{PlainTextRendererOptions, SpoilerPolicy};
use markdown_commonmark_contracts::{Link, LinkForm};
use markdown_renderer::RenderPreset;
use markdown_renderer::RenderPresetBuilder;
use markdown_traq_contracts::{Embedding, Spoiler};
use std::sync::Arc;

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

    let links = TraqUrlClassifier::new(&config.origin)?;
    let explicit_links = markdown_commonmark_text::ExplicitLinkStyle::LabelAndDestination;
    let mut core =
        markdown_commonmark_text::plugin_with_options(markdown_commonmark_text::Options {
            explicit_links,
        });

    let link_labels = Arc::clone(&labels);
    core.replace::<Link>(move |link, nodes, ctx, output| {
        if link.form != LinkForm::Explicit
            && let Some(target) = links.classify_link(link)
        {
            return output.push(link_labels.for_target(&target));
        }

        explicit_links.render(link, nodes, ctx, output)
    })?;

    let mut references = markdown_traq_text::references::plugin();
    references.replace::<Embedding>(move |embedding, _, _, output| {
        if embedding.id.canonical().is_none() {
            return output.push(&embedding.literal);
        }

        output.push(labels.for_embedding(embedding.kind))
    })?;

    let mut spoiler = markdown_traq_text::spoiler::plugin();
    if config.spoilers == SpoilerPolicy::Reveal {
        spoiler.replace::<Spoiler>(|_, nodes, ctx, output| ctx.children(nodes, output))?;
    }

    let mut builder = RenderPresetBuilder::new();

    for plugin in [
        core,
        markdown_commonmark_text::html::plugin(),
        markdown_extensions_text::math::plugin_with_options(
            markdown_extensions_text::math::Options {
                style: markdown_extensions_text::math::Style::DelimitedTex,
            },
        ),
        markdown_extensions_text::mark::plugin(),
        markdown_extensions_text::strikethrough::plugin(),
        markdown_extensions_text::table::plugin(),
        references,
        markdown_traq_text::stamp::plugin(),
        spoiler,
        markdown_traq_text::spacing::plugin(),
    ] {
        builder.add(&plugin)?;
    }

    Ok(builder)
}

pub fn preset(origin: &str) -> Result<RenderPreset> {
    Ok(builder(origin)?.build()?)
}
