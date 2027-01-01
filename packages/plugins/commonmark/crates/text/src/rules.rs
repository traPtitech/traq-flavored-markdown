use crate::{ExplicitLinkStyle, Options};
use markdown_ast::Children;
use markdown_commonmark_contracts::*;
use markdown_renderer::{Context, Output, RenderPlugin, Result};

fn block<T>(
    _: &T,
    nodes: Children<'_>,
    context: &Context<'_>,
    output: &mut Output<'_>,
) -> Result<()> {
    context.children(nodes, output)?;
    output.push("\n")
}

fn line_break<T>(_: &T, _: Children<'_>, _: &Context<'_>, output: &mut Output<'_>) -> Result<()> {
    output.push("\n")
}

pub(crate) fn register(plugin: &mut RenderPlugin, options: Options) -> Result<()> {
    plugin.on::<Text>(|text, _, _, output| output.push(&text.value))?;
    plugin.on::<Paragraph>(block)?;
    plugin.on::<Heading>(block)?;
    plugin.on::<Blockquote>(block)?;
    plugin.transparent::<Emphasis>()?;
    plugin.transparent::<Strong>()?;
    plugin.transparent::<Image>()?;
    plugin.transparent::<ListItem>()?;

    plugin.on::<Softbreak>(line_break)?;
    plugin.on::<Hardbreak>(line_break)?;
    plugin.on::<ThematicBreak>(line_break)?;

    plugin.on::<InlineCode>(|code, _, _, output| output.push(&code.literal))?;

    plugin.on::<CodeBlock>(|code, _, _, output| {
        output.push(&code.literal)?;
        output.push("\n")
    })?;

    plugin.on::<Link>(move |link, nodes, context, output| {
        if link.form != LinkForm::Explicit || options.explicit_links == ExplicitLinkStyle::Label {
            return context.children(nodes, output);
        }

        output.push("[")?;
        context.children(nodes, output)?;
        output.push("](")?;
        output.push(&link.destination.url)?;
        output.push(")")
    })?;

    plugin.on::<List>(|list, nodes, context, output| {
        for (index, node) in nodes.enumerate() {
            let text = context.capture_children(std::iter::once(node))?;

            match list.kind {
                ListKind::Ordered { start, .. } => {
                    let number = u64::from(start.into_inner()) + index as u64;
                    output.push(&format!("{number}."))?;
                }
                ListKind::Bullet { .. } => output.push("•")?,
            }

            output.push(" ")?;
            output.push(text.trim())?;
            output.push("\n")?;
        }

        Ok(())
    })
}
