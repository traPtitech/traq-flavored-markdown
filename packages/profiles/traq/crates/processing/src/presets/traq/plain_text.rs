use super::labels::{DEFAULT, Labels};
use crate::Result;
use crate::links::{Target, TraqUrlClassifier};
use crate::rendering::SpoilerPolicy;
use markdown_commonmark_contracts::{Link, LinkForm};
use markdown_renderer::{RenderPreset, RenderPresetBuilder};
use markdown_traq_contracts::{Embedding, Spoiler};
use std::sync::Arc;

/// Build editable plain-text rules. An empty origin leaves URLs as text.
/// Block separators are retained; single-line formatting belongs to the caller.
pub fn builder(origin: &str) -> Result<RenderPresetBuilder> {
    configured_builder(origin, DEFAULT, SpoilerPolicy::default())
}

pub(crate) fn configured_builder(
    origin: &str,
    labels: Labels,
    spoilers: SpoilerPolicy,
) -> Result<RenderPresetBuilder> {
    let links = TraqUrlClassifier::new(origin)?;
    let labels = Arc::new(labels);
    let mut core =
        markdown_commonmark_text::plugin_with_options(markdown_commonmark_text::Options {
            explicit_links: markdown_commonmark_text::ExplicitLinkStyle::LabelAndDestination,
        });

    let link_labels = Arc::clone(&labels);
    core.wrap::<Link>(move |link, output, next| {
        if link.form != LinkForm::Explicit
            && let Some(target) = links.classify_link(link)
        {
            return output.push(link_labels.for_kind(target.kind));
        }

        next(output)
    })?;

    let mut references = markdown_traq_text::references::plugin();
    references.wrap::<Embedding>(move |embedding, output, next| {
        match Target::from_embedding(embedding) {
            Some(target) => output.push(labels.for_kind(target.kind)),
            None => next(output),
        }
    })?;

    let mut spoiler = markdown_traq_text::spoiler::plugin();
    if spoilers == SpoilerPolicy::Reveal {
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
