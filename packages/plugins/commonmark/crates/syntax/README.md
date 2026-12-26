# markdown-commonmark-syntax

The CommonMark block and inline syntax implementation depends on parser
core and CommonMark node contracts.

`Syntax::new()` exposes individual plugins. Start with `syntax.core` for text
nodes, blank lines, the paragraph fallback and the block policy. For example,
add `syntax.heading` to recognize ATX and Setext headings.

```rust
use markdown_commonmark_contracts::Heading;
use markdown_commonmark_syntax::Syntax;
use markdown_parser::GrammarBuilder;

let syntax = Syntax::new();
let mut builder = GrammarBuilder::new();
builder.add(&syntax.core)?;
builder.add(&syntax.heading)?;

let parser = builder.build_parser()?;
let document = parser.parse("# Heading")?;
let node = document.children().next().unwrap();
assert_eq!(node.payload::<Heading>().unwrap().level, 1);
# Ok::<(), Box<dyn std::error::Error>>(())
```

To register all CommonMark syntax except raw HTML, call
`syntax.register(&mut builder)?` on a fresh builder. Add `html::plugin()`
for raw HTML. Use the `syntax.inline` and `syntax.block` rule references to
position plugins as shown in the [composition example](examples/compose.rs).

`syntax.link` and `syntax.image` each install the shared `commonmark/references`
provider for reference definitions and closing brackets. The builder keeps one
copy while either plugin is active. CommonMark forbids nested links. The parser
URL-encodes destinations and leaves protocol filtering to the rendering host.

Run the standalone composition example from the repository root.

```sh
cargo run -p markdown-commonmark-syntax --example compose
```

See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for notices covering
third-party algorithms and data.
