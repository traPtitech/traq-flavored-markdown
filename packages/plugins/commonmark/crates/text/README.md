# markdown-commonmark-text

Plain-text renderer plugins for CommonMark ASTs. They do not depend on the
CommonMark parser or traQ implementation. `plugin()` handles ordinary nodes and
`html::plugin()` handles HTML nodes.

Links render their labels, code renders its content, and lists include their
markers. HTML node contents are returned as text, so a consumer that passes the
result to an HTML sink is responsible for escaping it.

Use `plugin_with_options()` with
`ExplicitLinkStyle::LabelAndDestination` to render explicit links as
`[label](destination)`.

```rust
use markdown_commonmark_contracts::Link;
use markdown_commonmark_text as commonmark;
use markdown_renderer::RenderPresetBuilder;
use markdown_renderer::Renderer;

let mut plugin = commonmark::plugin();
plugin.replace::<Link>(|link, _, _, output| {
    output.push(&link.destination.url)
})?;
let mut builder = RenderPresetBuilder::new();
builder.add(&plugin)?;
builder.add(&commonmark::html::plugin())?;
let renderer = Renderer::new(&builder.build()?);
# Ok::<(), markdown_renderer::Error>(())
```

Use `wrap::<Link>` for conditional policies. Calling `next(output)` delegates
to the configured link style, including any later replacement. Factory calls
and existing presets retain their own snapshots.

Paragraph boundaries are preserved. Whitespace normalization and notification
delivery belong to higher-level plain-text processing.
