# markdown-renderer

The grammar-independent framework for rendering typed AST nodes to strings. It
depends only on the AST and shared declarations, not on CommonMark, traQ, a
parser, or a codec.

```rust
use markdown_ast::{DocumentBuilder, NodeInput, NodeData, NodeRole, Span};
use markdown_definitions::PluginDeclaration as Declaration;
use markdown_renderer::RenderPlugin;
use markdown_renderer::RenderPresetBuilder;
use markdown_renderer::Renderer;

#[derive(Debug, Clone, PartialEq)]
struct Text(String);
impl NodeData for Text {
    fn structure() -> &'static markdown_ast::NodeStructure {
        const { &markdown_ast::NodeStructure::any(NodeRole::Inline) }
    }
    fn payload_bytes(&self) -> usize { self.0.len() }
}

let prefix = String::from("hello ");
let mut plugin = RenderPlugin::new(&Declaration::new("greeting"));
plugin.on::<Text>(move |text, _, _, output| {
    output.push(&prefix)?;
    output.push(&text.0)
})?;
let mut builder = RenderPresetBuilder::new();
builder.add(&plugin)?;
let renderer = Renderer::new(&builder.build()?);
let root = NodeInput::leaf(Span { start: 0, end: 5 }, Text("world".into()));
let document = DocumentBuilder::from_nodes("world".into(), vec![root]).finish()?;
assert_eq!(renderer.render(&document)?, "hello world");
# Ok::<(), markdown_renderer::Error>(())
```

`RenderPlugin::on` registers a handler for one concrete node type. Handler closures
are `Send + Sync` and can retain configuration. `replace::<T>` changes a
registered implementation in that plugin. Use `wrap::<T>` to conditionally
delegate to it. Both operations require a registered type. Later wrappers
surround earlier ones and stay in place across replacements. A wrapper calls
`next(output)` to continue with the same node, context and output budget.
Missing and duplicate registrations leave the plugin unchanged. Builders,
presets and renderers retain the snapshot selected at registration.

`render(&document)` resolves handlers for every node before rendering and reuses
those references for the duration of the call. Register `transparent::<T>()`
for containers that simply forward their children. The renderer traverses
these containers iteratively. Custom handlers and wrappers control delegation
and use the call stack when they invoke child handlers.

The document carries the tree limits checked at construction. `RenderLimits`
defaults to 1 MiB of output and 8 MiB of writes including temporary captures.
Handlers write through `Output`. Call `context.children(nodes, output)` to stream
children directly into the output. Use `capture_children` when transforming
rendered children.

`builder.add(&plugin)` returns a `RegistrationHandle`. Removal uses that
handle, so editing the plugin never changes which registration is removed.
