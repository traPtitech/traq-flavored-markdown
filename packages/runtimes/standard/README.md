# Standard Markdown runtime

The Rust crate `markdown-standard-runtime` provides the CommonMark parser
and a catalog of optional extensions. Run `cargo test -p markdown-standard-runtime`
to exercise it independently of traQ.

```rust
use markdown_standard_runtime::{ast, commonmark, compile, plugins::extensions};

let grammar = commonmark();
let plain = compile(&grammar)?.with_output(ast())?;

let extended = grammar.with_order("standard").with(extensions::math());
let math = compile(&extended)?.with_output(ast())?;

let source = "$x$ is text";
assert_ne!(plain.parse(source)?, math.parse(source)?);
# Ok::<(), Box<dyn std::error::Error>>(())
```

`commonmark()` returns the [full CommonMark selection](../../profiles/commonmark/crates/features/src/lib.rs),
including raw HTML. `minimal()` selects only text, blank lines and paragraphs
under the `standard` order. Add `plugins::commonmark::heading()` to recognize
ATX and Setext headings.

Use the `standard` order to add extensions to either selection.
The available extensions are `math`, `mark`, `strikethrough`, `table`
and `linkify`. The [order declarations](../../profiles/commonmark/crates/features/src/order.rs)
place their rules relative to CommonMark.

For JSON hosts, `compile_json` accepts the serialized grammar and returns a
native grammar for `parse` and `parse_with_syntax`.
