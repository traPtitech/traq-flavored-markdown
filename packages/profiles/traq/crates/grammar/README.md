# traq-markdown-grammar

The [traQ profile](src/presets.rs) defines the selections that the SDKs share.
`minimal()` selects the CommonMark core. `v1()` adds the full CommonMark
selection except HTML, then enables extensions and traQ plugins. Both use
the `traq/v1` rule order. `commonmark()` includes HTML and uses the
`commonmark` order.

```rust
use traq_markdown_grammar::{Parser, Preset, minimal, plugins, syntax_catalog};

let parser = Preset::TraqV1.parser();
let message = parser.parse("**hello** :stamp:")?;

let headings = minimal().with(plugins::commonmark::heading());
let rules = headings.compile(syntax_catalog())?;
let document = Parser::new(&rules).parse("# hello")?;
# Ok::<(), Box<dyn std::error::Error>>(())
```

Parse the stored names `commonmark` and `traq.v1` with `name.parse::<Preset>()`.
Call `selection()` for an immutable grammar, `builder()` for editable native
rules, or `grammar()` to borrow the cached compilation.

The [catalog](src/catalog.rs) registers the plugin families and inserts traQ
rules into the [standard order](../../../standard/crates/features/src/lib.rs).
Each syntax plugin defines its own typed rule IDs and supported variants.
The [recipe exporter](src/bin/export-traq-recipes.rs) resolves each shared
selection against this catalog before generating TypeScript, Go and Kotlin
bindings.

Run `cargo run -p traq-markdown-grammar --example parse` for an example of
customizing the parser.
