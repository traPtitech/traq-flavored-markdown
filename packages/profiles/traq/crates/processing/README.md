# traQ processing presets

Use the `traq-markdown` crate to parse a message, extract metadata and render
plain text. This lower-level crate supplies reusable traQ processing presets
for applications that already have a validated document.

```rust
use traq_markdown_processing::{
    extraction::{MessageExtractor, MessageExtractorOptions},
    rendering::{PlainTextRenderer, PlainTextRendererOptions},
};

let origin = "https://q.example.test";
let extractor = MessageExtractor::new(MessageExtractorOptions { origin: origin.into() })?;
let renderer = PlainTextRenderer::new(PlainTextRendererOptions {
    origin: origin.into(),
    ..Default::default()
})?;

let message = extractor.extract(&document)?;
let text = renderer.render(&document)?;
```

`MessageExtraction::message_markdown` preserves Markdown in the message body.
The renderer produces display text and collapses whitespace by default.

## Configure a preset

`plain_text::builder(origin)` and `references::builder()` return editable
builders. After adding or removing plugins, call `build()` and pass the preset to
the generic renderer or extractor. Existing runtime instances retain their own
configuration.

Spoilers retain
newlines while they are rendered, then mask other Unicode scalar values with
`█`. `origin` may be empty to disable special attachment and citation display;
otherwise it is limited to 2,048 UTF-8 bytes. Exact `/files/{uuid}` and
`/messages/{uuid}` URLs below that origin are recognized after removing a query
or fragment. UUIDs normalize to lowercase. Other paths and URLs requiring
normalization are ordinary links.
The standalone `presets::traq::message::Extractor::new(origin)` constructor also
checks this byte limit and returns `Result<Extractor>`.

## Messages and reference embedding

Reference extraction returns normalized user, group, and channel IDs while
preserving order, duplicates, and references inside spoilers. Code text does not
produce reference nodes. `extraction::MessageExtractor` collects references, the Markdown
body, and attachment and citation IDs in one AST traversal after validation.
Message extraction preserves
explicit Markdown links, and excludes code and math strings from attachment and
citation discovery. Identity lookup and notification delivery remain application
responsibilities.

`embedding::candidates(&document)` identifies ordered lookup attempts with
UTF-8 byte offsets into the original source. For application lookups,
`embedding::plan(&document)` takes an independent snapshot of the source and
candidates. Call `plan.apply(resolve)` to replace resolved references or
`embedding::unembed(&document)` to restore labels for copying.

For several origins or a combination of extraction and label restoration,
`ReferenceIndex::new(&document)` retains the original visits for references,
embeddings and links. `ReferenceIndex::with_embedding_plan(&document)` also
collects candidate ranges during that traversal. Each output uses fresh state
and the same source. A single projection can use its direct consumer.

Both consumers borrow the same validated document. Default limits are 65,536
source bytes, 8 MiB of logical payload, 16,384 nodes and depth 64. Custom nodes
declare their structure and payload size through `NodeData`.
