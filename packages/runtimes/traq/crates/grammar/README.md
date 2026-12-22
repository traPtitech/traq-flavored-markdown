# traq-markdown-grammar

The typed grammar distribution layer. It combines CommonMark, extensions, and traQ
extensions; their individual syntax crates own the rules themselves.

`traq-markdown-features` joins each feature's shared declaration, native payload
types, SDK export member, implementation factories, and profile membership.
The grammar presets and exported plugin catalog select entries from that table;
their typed rule precedence belongs to the selected grammar profile. Both native presets reuse
one CommonMark syntax instance. The `syntax` Cargo feature keeps this assembly
independent of renderer implementations.

```rust
use traq_markdown_grammar::Parser;
use traq_markdown_grammar::presets;
use traq_markdown_grammar::syntax::extensions;

let parser = presets::traq::v1::parser();
let document = parser.parse("**hello** :stamp:")?;

let mut builder = presets::traq::v1::builder();
let math = builder.registration(extensions::math::plugin()).expect("preset math");
builder.remove(&math)?;
let customized = Parser::new(&builder.build()?);
let inline = customized.parse_inline("$x$")?;
# Ok::<(), Box<dyn std::error::Error>>(())
```

`presets::commonmark` and `presets::traq::v1` provide reusable parsers,
grammars, and editable builders. The application maps stored source to a grammar
version; future versions are added as new presets such as `traq::v2`.

`bindings::grammar(name)` looks up a stored version and compiles the selected
native preset on first use. The [v1 recipe](../../../../profiles/traq/recipes/v1.json)
derives its plugin selection from CommonMark. Its [rule order](../../../../profiles/traq/recipes/order-v1.json)
adds traQ rules to the standard order for each phase.

`bindings::syntax_catalog()` supplies the plugin implementations, supported
variants and named orders used by both native and SDK configurations. The
SDKs send stable plugin names and a rule order. The parser resolves the selected
rules by phase and name when compiling the grammar.

Run the example with `cargo run -p traq-markdown-grammar --example parse`.
`bun run check:architecture` verifies the dependency direction and confirms that
native renderers and extractors do not use the AST codec.
