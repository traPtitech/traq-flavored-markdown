# traq-markdown-grammar

This crate combines CommonMark, extensions and traQ syntax. Each syntax crate
owns the rules for its plugins.

`traq-markdown-features` combines the [feature table](../../../../profiles/traq/crates/features/src/registry.rs)
with the individual CommonMark syntax plugins that share the core node contracts.
The [traQ profile](../../../../profiles/traq/crates/features/src/profiles.rs)
supplies `minimal()` for the CommonMark core and `v1()` for traQ messages.
Both use the `traq/v1` order, derived from the
[standard rule order](../../../../profiles/standard/crates/features/src/lib.rs).
The full [`commonmark()` grammar](../../../../profiles/commonmark/crates/features/src/lib.rs)
includes HTML and uses the `commonmark` order.

```rust
use traq_markdown_grammar::{Parser, bindings::syntax_catalog, minimal, plugins, v1};

let headings = minimal().with(plugins::commonmark::heading());
let rules = headings.compile(syntax_catalog())?;
let document = Parser::new(&rules).parse("# hello")?;

let without_math = v1().without(plugins::extensions::math());
let rules = without_math.compile(syntax_catalog())?;
let inline = Parser::new(&rules).parse_inline("$x$")?;
# Ok::<(), Box<dyn std::error::Error>>(())
```

`presets::commonmark` and `presets::traq::v1` provide reusable parsers,
compiled rules and editable builders. `bindings::grammar(name)` maps the
stored versions `commonmark` and `traq.v1` to those native presets and caches
the compiled rules on first use.

`bindings::syntax_catalog()` supplies the plugin implementations, supported
variants and named orders used by both native and SDK configurations. The
SDKs send stable plugin names and a rule order. The parser resolves the selected
rules by phase and name when compiling the grammar.

Use `bindings` for the catalog and serialized configuration types. Import
`Grammar`, `Plugin` and `GrammarConfigurationError` from `traq_markdown_grammar`.
For a custom catalog, import `CatalogBuilder` and `RuleOrder` from `markdown_grammar`.

Run the example with `cargo run -p traq-markdown-grammar --example parse`.
`bun run check:architecture` verifies the dependency direction and confirms that
native renderers and extractors do not use the AST codec.
