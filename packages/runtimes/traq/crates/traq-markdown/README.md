# traq-markdown

Parse a message once and borrow its document for each consumer. Spans are half-open UTF-8 byte ranges in the original source.

```rust
use traq_markdown::{v1, MessageExtractor, PlainTextRenderer};

let parser = v1::parser();
let document = parser.parse("**hello**")?;
let extractor = MessageExtractor::new(Default::default())?;
let renderer = PlainTextRenderer::new(Default::default())?;

assert_eq!(extractor.extract(&document)?.message_markdown, "**hello**");
assert_eq!(renderer.render(&document)?, "hello");
# Ok::<(), Box<dyn std::error::Error>>(())
```

Use `parse_with_syntax` or `parse_inline_with_syntax` when you need original delimiters. Look them up with `parsed.syntax_for(node)` on nodes from `parsed.document()`.

```rust
use traq_markdown::{syntax::extensions::math, v1};

let mut builder = v1::builder();
builder.remove_plugin(math::plugin())?;
let parser = builder.build_parser()?;
let parsed = parser.parse_inline_with_syntax("**hello**")?;
let node = parsed.document().first_child().unwrap();
assert_eq!(parsed.syntax_for(node).unwrap().markers.len(), 2);
# Ok::<(), Box<dyn std::error::Error>>(())
```

A plan borrows its original source. Resolve a candidate to an ID or return `None` to try the next lookup.

```rust
use traq_markdown::{plan_reference_embedding, v1};

let document = v1::parser().parse_inline("😀 @alice")?;
let plan = plan_reference_embedding(&document)?;
let unchanged = plan.apply(|_, _| None)?;
assert_eq!(unchanged, document.source());
# Ok::<(), Box<dyn std::error::Error>>(())
```

The `nodes` module exposes typed payloads. Use the individual grammar and processing crates to implement syntax rules or custom handlers.
