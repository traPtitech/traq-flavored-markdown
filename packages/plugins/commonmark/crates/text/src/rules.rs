use crate::{ExplicitLinkStyle, Options};
use markdown_ast::Children;
use markdown_commonmark_contracts::*;
use markdown_renderer::{Context, Output, RenderPlugin, Result};

fn block<T>(_: &T, nodes: Children<'_>, ctx: &Context<'_>, output: &mut Output<'_>) -> Result<()> {
    ctx.children(nodes, output)?;
    output.push("\n")
}

pub(crate) fn register(renderer: &mut RenderPlugin, options: Options) -> Result<()> {
    renderer.on::<Text>(|v, _, _, output| output.push(&v.value))?;
    renderer.on::<Paragraph>(block)?;
    renderer.on::<Heading>(block)?;
    renderer.on::<Blockquote>(block)?;
    renderer.transparent::<Emphasis>()?;
    renderer.transparent::<Strong>()?;
    renderer.transparent::<Image>()?;
    renderer.transparent::<ListItem>()?;
    renderer.on::<Softbreak>(|_, _, _, output| output.push("\n"))?;
    renderer.on::<Hardbreak>(|_, _, _, output| output.push("\n"))?;
    renderer.on::<ThematicBreak>(|_, _, _, output| output.push("\n"))?;

    renderer.on::<InlineCode>(|v, _, _, output| output.push(&v.literal))?;

    renderer.on::<CodeBlock>(|v, _, _, output| {
        output.push(&v.literal)?;
        output.push("\n")
    })?;

    renderer.on::<Link>(move |link, nodes, context, output| {
        if link.form != LinkForm::Explicit || options.explicit_links == ExplicitLinkStyle::Label {
            return context.children(nodes, output);
        }

        output.push("[")?;
        context.children(nodes, output)?;
        output.push("](")?;
        output.push(&link.destination.url)?;
        output.push(")")
    })?;

    renderer.on::<List>(|list, nodes, ctx, output| {
        for (index, node) in nodes.enumerate() {
            let marker = match list.kind {
                ListKind::Ordered { start, .. } => format!("{}.", u64::from(start) + index as u64),
                ListKind::Bullet { .. } => "•".into(),
            };

            let text = ctx.capture_children(std::iter::once(node))?;
            output.push(&marker)?;
            output.push(" ")?;
            output.push(text.trim())?;
            output.push("\n")?;
        }

        Ok(())
    })
}
