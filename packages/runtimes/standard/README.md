# Standard Markdown runtime

The Rust crate `markdown-standard-runtime` provides the CommonMark parser
and a catalog of optional extensions. Run `cargo test -p markdown-standard-runtime`
to exercise it independently of traQ.

```rust
use markdown_standard_runtime::{ParseMode, compile, parse, parser};

let plain = parser().parse("$x$ is text").unwrap();
let math = compile(r#"{
    "order": "standard",
    "plugins": [{"plugin": "commonmark/core"}, {"plugin": "extensions/math"}]
}"#).unwrap();

let formula = parse(&math, "$x$ is text", ParseMode::Document).unwrap();
assert_ne!(plain, formula);
```

The default parser uses `commonmark/core` and `commonmark/html`.
To select extensions, specify the `standard` order and include
`commonmark/core` along with the desired plugins. HTML is optional.
The available extensions are `math`, `mark`, `strikethrough`, `table`
and `linkify`. The [order changes](../../profiles/commonmark/recipes/order-extensions.json)
place their rules relative to CommonMark. Each compiled grammar uses the rules
of its selected plugins.
