# Standard Markdown runtime

The Rust crate `markdown-standard-runtime` provides the CommonMark parser
and a catalog of optional extensions. Run `cargo test -p markdown-standard-runtime`
to exercise it independently of traQ.

```rust
use markdown_standard_runtime::{Grammar, PluginSelection, ast, commonmark, compile};

let plain = compile(&commonmark())?.with_output(ast())?;
let math = compile(&Grammar {
    order: "standard".into(),
    plugins: ["commonmark/core", "extensions/math"]
        .map(|name| PluginSelection { plugin: name.into(), variant: None })
        .into(),
})?.with_output(ast())?;

let source = "$x$ is text";
assert_ne!(plain.parse(source)?, math.parse(source)?);
# Ok::<(), Box<dyn std::error::Error>>(())
```

The default parser uses `commonmark/core` and `commonmark/html`.
To select extensions, specify the `standard` order and include
`commonmark/core` along with the desired plugins. HTML is optional.
The available extensions are `math`, `mark`, `strikethrough`, `table`
and `linkify`. The [order changes](../../profiles/commonmark/recipes/order-extensions.json)
place their rules relative to CommonMark. Each compiled grammar uses the rules
of its selected plugins.

For JSON hosts, `compile_json` accepts the serialized grammar and returns a
native grammar for `parse` and `parse_with_syntax`.
