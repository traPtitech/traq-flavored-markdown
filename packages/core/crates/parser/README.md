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
use markdown_parser::rules::block::BlockRule;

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

Inline and text rules exchange `ViewOffset` and `ViewRange`; block rules receive
`LineIndex` values and typed view ranges for their lines. `SourceView::span_for`
maps those ranges to original UTF-8 source spans, preserving CRLF, NUL, tab, and
container transformations. `SourceView::range` and `offset` check raw byte indexes
at scanner boundaries. Original `SourceOffset` values cannot be used as match
endpoints. Cursor advancement and accepted matches still validate UTF-8 boundaries
and charge the shared work budget.

`SourceView::source_spans(range)` returns the original UTF-8 byte spans that
actually contribute to a view range. It excludes removed quote/list prefixes and
table escapes, even after nested selections. Successive forward spans that touch
or overlap are coalesced; otherwise they remain in view order. An empty range
has no contributing source. CRLF and NUL normalization retain their complete
original spelling, and any selected part of an expanded tab refers to the whole
original tab. These spans describe source coverage, not decoded display text.
`span_for` and `source_offset` keep their existing boundary mapping for AST
envelopes and diagnostics. A joined boundary can therefore include a removed
prefix in an AST envelope while `source_spans` excludes it. Internally, exact
origins use compact linear/replacement segments shared by contiguous subviews.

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
`BlockMatch::with_detached_markers` for detached markers from `SourceView::syntax_markers`.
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

`BlockRule::new(start)` registers a single start function. Return `Ok(None)`
to try the next rule. A successful start chooses how to finish the block.
The fallback receives the same input and returns `Result<BlockMatch, ParseError>`
to handle every remaining line.

- `BlockMatch::node(end, node)` and `BlockMatch::ignore(end)` complete the match
  within the lines that have a confirmed container prefix.
- `BlockMatch::leaf(finish)` lets a leaf such as a paragraph consume continuation
  lines. Check `input.is_continuation(line)` to distinguish an omitted prefix.
- `BlockMatch::container(finish)` lets child rules decide how many lines belong
  to the container. Use `input.prefixed` for a repeated line prefix or
  `input.children` for a custom projection such as a list item.

Each finish callback returns a complete match. During resolution, the parser
applies accepted definitions and detached syntax markers in document order.
Use `on_accept` to update parse state when the rule is accepted.
Use `input.is_first_line()` to identify the start of a container. Sibling
containers can share the same projected source and line index.
