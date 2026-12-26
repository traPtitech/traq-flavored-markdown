# markdown-parser

The grammar-independent parsing core. It executes rules, tracks source spans,
handles delimiters, composes grammars, and enforces resource limits. It contains
no CommonMark or traQ grammar, node contracts, or codec dependency.

```rust
use markdown_definitions::PluginDeclaration as Declaration;
use markdown_parser::GrammarBuilder;
use markdown_parser::NodeData;
use markdown_parser::NodeRole;
use markdown_parser::Parser;
use markdown_parser::SyntaxPlugin;
use markdown_parser::rules::block::{BlockRule, BlockStart};

#[derive(Debug, Clone, PartialEq)]
struct Text(String);
impl NodeData for Text {
    fn structure() -> &'static markdown_ast::NodeStructure {
        const { &markdown_ast::NodeStructure::any(NodeRole::Inline) }
    }
    fn payload_bytes(&self) -> usize { self.0.len() }
}

let declaration = Declaration::new("text");
let mut plugin = SyntaxPlugin::new(&declaration);
plugin.text(Text);
plugin.add(BlockRule::fallback(|input, _| {
    input.leaf(input.start + 1, Text(input.current().into()).into())
        .map(BlockStart::Complete)
}));

let mut builder = GrammarBuilder::new();
builder.add(&plugin)?;
let parser = Parser::new(&builder.build()?);

let lines = parser.parse("one\ntwo")?;
assert_eq!(lines.children().count(), 2);

let document = parser.parse_inline("hello")?;
assert_eq!(document.first_child().unwrap().payload::<Text>(), Some(&Text("hello".into())));
# Ok::<(), Box<dyn std::error::Error>>(())
```

Implementations are created from shared declarations. Editing a plugin after it
is registered creates a new snapshot; existing grammars and parsers do not
change. Every grammar requires exactly one plain-text provider and one block
fallback so it supports both document and inline parsing. Every external plugin node
implements `NodeData::structure` and `NodeData::payload_bytes` so existing block and
inline containers can validate it and its owned payload is budgeted. Nodes do
not need serde or codec registration. Completed ASTs are validated against data,
span, sibling order, depth, node count, and payload size. `ParseLimits::document`
uses the same `ValidationLimits` as codecs and AST consumers. Its defaults are
65,536 source bytes, 8 MiB of payload, 16,384 nodes, and depth 64;
`ParseLimits::work` is specific to parsing. Consumers borrow the finished `&Document`.
`Document::check_limits` applies new limits to the stored validation statistics.

Inline and text rules exchange `ViewOffset` and `ViewRange`. Block rules receive
`LineIndex` values and typed view ranges for their lines. `SourceView::range` and
`offset` check raw byte indexes at scanner boundaries. Cursor advancement and
accepted matches validate UTF-8 boundaries and charge the shared work budget.

`InlineMatch::literal(end)` keeps the matched bytes available to text rules.
`InlineMatch::decoded_text(end, value)` supplies the final text for an escape or
character reference. The parser joins adjacent text before creating a node.

Use `SourceView::source_span(range)` for the single original UTF-8 byte interval
between the mapped endpoints of an AST node or diagnostic. Use
`SourceView::source_fragments(range)` for the bytes that contributed to the
selection. For example, selecting `a\nb` inside `> a\n> b` gives a single span
covering `a\n> b` and two fragments covering `a\n` and `b`.

Fragments follow view order. Successive forward spans that touch or overlap
coalesce. An empty range yields no fragments. CRLF and NUL normalization retain
their complete original spelling, and any selected part of an expanded tab
refers to the whole original tab.

`Parser::parse_with_syntax` and `parse_inline_with_syntax` return a `ParsedSyntax`
that owns its document and source facts. For a node in `parsed.document()`,
`parsed.syntax_for(node)` returns the available original-byte `content` ranges and grouped markers (`open`, `close`,
`prefix`, `info`, `separator`, or `definition`). Prefix markers also retain the
number of consumed parser-view columns, including partially consumed tabs.
Their `text` retains prefix spelling with whole tabs restored and partial tabs
represented as spaces, so consumers can construct continuation prefixes.
Accepted definitions without AST nodes appear in `ParsedSyntax::detached`.
Rules construct facts with `SourceView::syntax` or `prefix_syntax`, then attach
them with `InlineMatch::leaf_with_syntax`, `DraftNode::with_syntax`, or
`CompletedBlock::with_detached_markers` for detached markers from `SourceView::syntax_markers`.
During ordinary parsing these helpers return no source facts. `captures_syntax()` lets rules avoid optional preparation.
Delimiter pairing and bracket resolution record their accepted markers directly;
no second parser or source heuristic reconstructs those decisions. Captured
facts are checked against the original UTF-8 source and charged to the parse
work budget. Only the syntax entry points collect these records.

`markdown_runtime_grammar::Catalog` is a distribution-layer API. It registers implementations
with `plugin(&plugin)` and validated preset compositions with `preset(&builder)`.
Its numeric handles are internal binding references, not persistent IDs. Normal
applications should use the preset instances from their distribution package.
The parser’s optional `serde` and `contracts` features serialize parser phases
and export their schema. Distribution bindings own their
configuration and error DTOs; AST JSON belongs to `markdown-codec`.

The public TypeScript and Go SDKs use this core through the Wasm distribution
layer. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for notices covering
third-party algorithms.

Public APIs are organized by responsibility: `grammar` supplies composition,
`rules` supplies block/inline matches, budgets, and parse state, and `source`
supplies checked source coordinates. The parser execution engine is private.

## Rule precedence

`GrammarBuilder::before` adds a constraint between rules in the same phase.
Give a rule a public address with `.identified_by(RuleId::new("app", "badge"))`.
The plugin key, phase and rule name together identify one registered rule.
Use `builder.before_id(first, second)?` to select the current implementations
of two addresses. The phase type (`Block`, `Inline` or `Text`) is checked at
compile time. A block callback can query `input.has_rule(id)` to coordinate
with another selected rule. CommonMark uses this to enable Setext underlines
alongside ATX headings.

`BlockRule::fallback(start)` reserves the last position in the block phase.
CommonMark uses this position for paragraphs so extensions can add block
syntax in any registration order. A missing or duplicate fallback or a conflicting order
fails the build. Removing a plugin drops constraints involving its rules.
`reorder` selects a complete order consistent with all registered constraints.
Placing the fallback before another block rule or reversing a `before` edge
rejects the order and preserves the builder's previous state.

`builder.resolve()?` validates the definition and resolves its order once.
Use `resolved.rules()` to inspect each plugin and rule together or
`resolved.describe()` for diagnostics. Compiled grammars expose the same
order through `grammar.rules()`.

## Starting a block

`BlockRule::new(start)` takes a function returning
`Result<Option<BlockStart>, ParseError>`. Return `Ok(None)` to try the next
rule. The fallback returns `Result<BlockStart, ParseError>` to handle every
remaining line.

- `BlockStart::Complete(block)` accepts a `CompletedBlock` within the lines
  that have a confirmed container prefix. Use `BlockStart::node` or
  `BlockStart::ignore` for simple cases.
- `BlockStart::leaf(finish)` lets a paragraph or other leaf consume continuation
  lines. Check `input.is_continuation(line)` to identify an omitted prefix.
- `BlockStart::container(finish)` gives the callback a `ContainerInput`.
  Use `input.prefixed` for a repeated line prefix or `input.children` for a
  custom projection such as a list item. The returned `ChildBlocks` reports
  the number of accepted lines through `consumed_lines()`.

Both callbacks return `Result<CompletedBlock, ParseError>`. Attach state updates
with `CompletedBlock::on_accept` and detached markers with
`CompletedBlock::with_detached_markers`. The parser checks the end line before
applying these effects in document order, parent before children.

Use `input.is_first_line()` to identify the start of a container. Sibling
containers can share the same projected source and line index.

Use `DraftNode::after_children(span, payload, children, update)` when a parent
depends on its children. The callback receives the typed parent payload by
mutable reference and the resolved child blocks as a shared slice. For example,
the CommonMark list rule reads each item's spacing metadata to decide whether
the list is tight. The parser validates the resulting payload with the document.
