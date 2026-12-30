# markdown-ast

A typed, grammar-independent AST. Node data and validation belong to the
contract crate that owns the data type. This crate uses only the standard
library: it has no CommonMark types, serde dependency, or contract registry.

```rust
use markdown_ast::{DocumentBuilder, NodeData, NodeInput, NodeRole, Span};

#[derive(Debug, Clone, PartialEq)]
struct Heading { level: u8 }

impl NodeData for Heading {
    fn structure() -> &'static markdown_ast::NodeStructure {
        const { &markdown_ast::NodeStructure::any(NodeRole::Block) }
    }
    fn payload_bytes(&self) -> usize { 0 }
    fn validate_payload(&self, _children: &[NodeInput]) -> Result<(), markdown_ast::PayloadError> {
        if (1..=6).contains(&self.level) {
            Ok(())
        } else {
            Err(markdown_ast::PayloadError::new("heading level from 1 to 6"))
        }
    }
}

let mut builder = DocumentBuilder::new("## A");
builder.push(NodeInput::leaf(Span { start: 0, end: 4 }, Heading { level: 2 }));
let document = builder.finish().unwrap();
let node = document.first_child().unwrap();
assert_eq!(node.payload::<Heading>().unwrap().level, 2);
```

`NodeInput::new(span, data, children)` accepts a concrete data type. `AnyPayload` holds
type-erased data while a parser is still determining children and positions.
`node.payload::<T>()` borrows the stored value without copying or serializing it.
Adding a node type never requires a core enum change.

`SourceText::new(&source)` borrows the original UTF-8 text. Its `slice(span)`
and `replace(&edits)` methods use checked byte offsets and preserve BOM, CRLF,
NUL, and all other untouched bytes. `SourceEdit::new(span, text)` accepts a
borrowed string or an owned replacement. Supply ordered, disjoint ranges.
Processors that prefer outer edits select those ranges before calling this
helper. `replace_with_limit(&edits, bytes)` checks every range and the
complete output size before allocating the result.

## Immutable traversal

A finished document owns preorder records and typed payloads in parallel vectors.
Each record stores its parent, sibling index, exclusive subtree end and UTF-8 span.
Use
`document.nodes()` for a linear scan of all `Node` values and
`document.first_child()` to start navigating by parent, child or sibling.
A `NodeId` is an index local to that snapshot. Resolve it on the same document
with `document.node(id)` and acquire new IDs after reparsing.

Use `document.children()` to iterate over roots. Call `document.try_visit()` when
descendants need state inherited from their parents.

## Validation

Every external plugin node must implement `NodeData::structure` and
`NodeData::payload_bytes`. A role declares block, inline, structural, or opaque
placement; existing parent contracts accept external nodes according to that
declaration without registering their types in core. Deliberately unrestricted
opaque nodes explicitly return `NodeStructure::opaque()` from their structure
implementation. `payload_bytes` counts UTF-8 bytes in strings and one unit
per array element, plus the recursively counted fields of each element.
`PayloadFields::dynamic_payload_bytes` supplies that field
accounting. Spare capacity and allocator overhead are excluded; this budget
does not bound retained allocator memory. `NodeData::validate_payload` checks a
node and its direct children. `DocumentBuilder::finish` validates source and
payload size, node count, depth, UTF-8 spans,
containment, source-ordered non-overlapping siblings, and every node's data. The
default limits are 65,536 source bytes, 8 MiB of payload bytes, 16,384 nodes,
and depth 64. Validation returns a `ValidationError` on failure and never checks
codec registrations or handlers. The structure contract is always checked before
the custom `validate_payload` hook, so a custom validator cannot bypass it.
The `markdown_definitions::node` attribute derives the ordinary implementation
and field accounting; `markdown_definitions::payload` handles nested data.

Use `#[markdown_definitions::node(role = Structural, parents(Row, HeaderRow), children = Inline)]`
to restrict a cell to a direct child of either row type. The equivalent
`NodeStructure::parents` field holds a nonempty slice of distinct `PayloadType`
values. With `parents: None`, a node can also appear at the document root,
including an inline fragment. `NodeInput::validate()` checks a detached node's
payload and child shape. The builder checks placement in the complete tree.

Use `DocumentBuilder::new(source)` and `push` to append roots in source order.
If the roots are already available, `DocumentBuilder::from_nodes(source, roots)`
takes ownership of the vector. Each input retains its subtree size.
`finish()` and `finish_with_limits(limits)` validate the inputs in preorder,
moving payloads directly into the document as each node passes its checks.
Parsers and codecs return the same immutable `Document`. Consumers borrow `&Document` and reuse its validation facts.

`NodeInput` and `Document` implement `Clone`, `PartialEq`, `Send`, and `Sync`.
A payload may contain values such as `NaN`, so equality is partial. The
`markdown-codec` crate handles JSON serialization.
