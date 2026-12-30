# markdown-extractor

Collects information from a typed AST with typed handlers. It depends only on
the AST and shared declarations, not on a grammar, parser, renderer, codec, or
traQ-specific result type.

```rust
use markdown_ast::{DocumentBuilder, NodeInput, NodeData, NodeRole, Span};
use markdown_definitions::PluginDeclaration as Declaration;
use markdown_extractor::Extractor;
use markdown_extractor::ExtractionPlugin;
use markdown_extractor::ExtractionPresetBuilder;

#[derive(Debug, Clone, PartialEq)]
struct Reference(String);
impl NodeData for Reference {
    fn structure() -> &'static markdown_ast::NodeStructure {
        const { &markdown_ast::NodeStructure::any(NodeRole::Inline) }
    }
    fn payload_bytes(&self) -> usize { self.0.len() }
}

let mut plugin = ExtractionPlugin::<Vec<String>>::new(&Declaration::new("references"));
plugin.on::<Reference>(|reference, _, result| {
    result.push(reference.0.clone());
    Ok(())
})?;
let mut builder = ExtractionPresetBuilder::new();
builder.add(&plugin)?;
let extractor = Extractor::new(&builder.build()?);
let root = NodeInput::leaf(Span { start: 0, end: 0 }, Reference("id".into()));
let document = DocumentBuilder::from_nodes(String::new(), vec![root]).finish()?;
assert_eq!(extractor.extract(&document)?, ["id"]);
# Ok::<(), markdown_extractor::Error>(())
```

The result type must implement `Default`; every call gets a new result. Handlers
are `Send + Sync` and are shared by extractors built from a preset, but the
result type does not need `Clone`, `Send`, or `Sync`.

Plugins are snapshot-based. Adding, removing, or editing a plugin never changes
an existing builder, preset, or extractor. Duplicate handlers are rejected.
`add` returns a stable registration handle; `remove` consumes its identity
independently of later edits to the original plugin.

`extract(&document)` visits every node in preorder and reuses the validation facts of the finished document.

`collect(document, collector)` owns the per-document state. It calls
`Collector::finish` with the original source after a successful traversal.
A pair of collectors shares one traversal and returns a pair of results.
Each collector controls the scope inherited by its descendants. Siblings
inherit the same parent scope.

`AnalysisContext` provides the visit, full source and original node spelling
through `text()`. Typed handlers receive the same context. Compose them with
other analyses using `extractor.collector::<E>()`, where `E` converts handler
errors to the enclosing analysis error type.
