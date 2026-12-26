# Standard Markdown runtime

The Rust crate `markdown-standard-runtime` provides the CommonMark parser
and a catalog of optional extensions. Run `cargo test -p markdown-standard-runtime`
to exercise it independently of traQ.

```rust
use markdown_standard_runtime::{PluginSelection, ast, commonmark, compile};

let mut grammar = commonmark();
let plain = compile(&grammar)?.with_output(ast())?;

grammar.order = "standard".into();
grammar.plugins.push(PluginSelection {
    plugin: "extensions/math".into(),
    variant: None,
});
let math = compile(&grammar)?.with_output(ast())?;

let source = "$x$ is text";
assert_ne!(plain.parse(source)?, math.parse(source)?);
# Ok::<(), Box<dyn std::error::Error>>(())
```

`commonmark()` returns the [full CommonMark selection](../../profiles/commonmark/recipes/commonmark.json),
including raw HTML. To build a smaller grammar, keep `commonmark/core`
for text, blank lines and paragraphs and select the other plugins individually.
For example, `commonmark/heading` enables ATX and Setext headings.

Use the `standard` order to add extensions to either selection.
The available extensions are `math`, `mark`, `strikethrough`, `table`
and `linkify`. The [order changes](../../profiles/commonmark/recipes/order-extensions.json)
place their rules relative to CommonMark.

For JSON hosts, `compile_json` accepts the serialized grammar and returns a
native grammar for `parse` and `parse_with_syntax`.
