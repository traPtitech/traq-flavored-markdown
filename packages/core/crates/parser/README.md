# markdown-parser

The grammar-independent parsing core. It executes rules, tracks source spans,
handles delimiters, composes grammars, and enforces resource limits. It contains
no CommonMark or traQ grammar, node contracts, or codec dependency.

A custom syntax plugin can depend on `markdown-parser` alone. The `nodes`
module supplies `#[node]` for syntax nodes, `#[payload]` for their nested data,
and `WireTypeKey` for types registered with a codec.

```rust
use markdown_parser::grammar::PluginDeclaration;
use markdown_parser::nodes::node;
use markdown_parser::rules::block::{BlockRule, BlockStart};
use markdown_parser::{GrammarBuilder, SyntaxPlugin};

#[node(role = Inline)]
#[derive(Debug, Clone, PartialEq)]
struct Text(String);

let declaration = PluginDeclaration::new("text");
let mut plugin = SyntaxPlugin::new(&declaration);
plugin.text(Text);
plugin.add(BlockRule::fallback(|input, _| {
    input.leaf(input.start + 1, Text(input.current().into()).into())
        .map(BlockStart::Complete)
}));

let mut builder = GrammarBuilder::new();
builder.add(&plugin)?;
let parser = builder.build_parser()?;

let lines = parser.parse("one\ntwo")?;
assert_eq!(lines.children().count(), 2);

let document = parser.parse_inline("hello")?;
assert_eq!(document.first_child().unwrap().payload::<Text>(), Some(&Text("hello".into())));
# Ok::<(), Box<dyn std::error::Error>>(())
```

Implementations are created from shared declarations. Editing a plugin after it
is registered creates a new snapshot; existing grammars and parsers do not
change. Every grammar requires exactly one plain-text provider and one block
fallback so it supports both document and inline parsing. The `node` macro
derives `NodeData::structure` and `NodeData::payload_bytes` to validate child
placement and account for owned data. See the [node declarations](../definitions/README.md)
for field constraints and handwritten implementations. Completed ASTs are validated against data,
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

Each `TextRule` receives the literal runs left by preceding rules. Call
`matches.emit(found)?` for each nonempty `TextMatch` in source order. Its
`start` and `end` are offsets in the view, so add `input.range.start` to
indexes into `input.text()`. Adjacent matches are valid. Each emission checks
the range, overlap, UTF-8 boundaries, and token and child-node limits before
the next candidate. The parser charges the length of each run. Use
`matches.spend(bytes)?` for extra scans and `matches.reserve_payload(bytes)?`
before copying expanded data. The first failed operation fails the parse.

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

Profiles register implementations, variants, and named rule orders with
[`markdown_grammar::CatalogBuilder`](../grammar/README.md). Applications use
the resulting catalog to compile selections from their distribution package.

The parser’s optional `serde` and `contracts` features serialize parser phases
and export their schema. Distribution bindings own the transport and error
representations. AST JSON belongs to `markdown-codec`.

The public TypeScript and Go SDKs use this core through the Wasm distribution
layer. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for notices covering
third-party algorithms.

Public APIs are organized by responsibility: `grammar` supplies composition,
`rules` supplies block/inline matches, budgets, and parse state, and `source`
supplies checked source coordinates. The parser execution engine is private.

## Rule precedence

`plugin.require(&provider)` declares a shared implementation. The builder
installs the provider once and keeps it while any consumer or explicit
registration remains. A conflicting implementation of the same declaration
rejects the entire addition. `builder.registration(...)` returns handles for
explicit registrations. `builder.plugins()` includes their providers.

`GrammarBuilder::before` adds a constraint between rules in the same phase.
Give a rule a public address with `.identified_by(RuleId::new("app/badges", "badge"))`.
The plugin key, phase and rule name together identify one registered rule.
Use `.named(...)` for its diagnostic label.
Use `RuleId::key()` or `SyntaxRule::key()` for a `RuleKey` containing the plugin,
phase and rule name. Rule names must be nonempty and exclude `/`.
`builder.apply_order(&keys)?` filters a profile's order to the active rules.
Every active rule must have a public ID and occur exactly once in the order.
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
`BuildError::PrecedenceCycle` reports the phase and the path of conflicting
rules, with the starting rule repeated at the end.

`builder.resolve()?` returns `ResolvedRules` bound to the current registrations.
Use `resolved.rules()` to inspect each plugin and rule together and
`resolved.describe()` for diagnostics. Call `resolved.compile()` to turn that
order into shared `CompiledRules` for `Parser::new`. The parser can outlive
the builder. `builder.build()?` combines resolution and compilation.

## Resource accounting

The parser charges nodes when accepting supplied subtrees and building each
parent. Rules use `Budget::token` for additional intermediate items such as
table cells, `Budget::spend` for extra scans and `Budget::reserve_payload`
before copying expanded payloads such as a repeated link destination.
Final document validation shares the remaining work budget.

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
  the number of accepted lines through `consumed_lines()`. Attach it to the
  parent with `DraftNode::projected(span, payload, children)`.

Both callbacks return `Result<CompletedBlock, ParseError>`. Attach state updates
with `CompletedBlock::on_accept` and detached markers with
`CompletedBlock::with_detached_markers`. The parser checks the end line before
applying these effects in document order, parent before children.

Use `input.is_first_line()` to identify the start of a container. Sibling
containers can share the same projected source and line index.

### Interrupting an open block

Use `rule.interrupts_line(|line| line.starts_with(":::note "))` for a
single-line predicate. Use `rule.interrupts` when the decision depends on
the caller's context, the following line, or additional work.

```rust
use markdown_parser::rules::block::BlockRule;

let rule = BlockRule::new(|_, _| Ok(None)).interrupts(|probe| {
    if !probe.line().starts_with(":::") {
        return Ok(false);
    }

    Ok(probe.next_line()? == Some("---"))
});
```

Call `input.interrupts(index, context, budget)?` from the open block. The
parser charges the candidate line once and each predicate it calls in grammar
order, stopping at the first match. A missing container prefix keeps a line
out of the candidate set and hides it from the preceding probe.

Use `probe.context::<T>()` to read the caller's context. Each call to
`probe.next_line()?` charges the returned line. Use `probe.spend(work)?` for
additional scans. A rule scanning its own body can call
`input.lookahead(index, budget)?` to charge a line, including its newline.
A prefix classifier receives the same work budget and returns
`Result<LinePrefix, ParseError>`.

Use `DraftNode::after_children(span, payload, children, update)` when a parent
depends on its children. The callback receives the typed parent payload by
mutable reference and the resolved child blocks as a shared slice. For example,
the CommonMark list rule reads each item's spacing metadata to decide whether
the list is tight. The parser validates the resulting payload with the document.
