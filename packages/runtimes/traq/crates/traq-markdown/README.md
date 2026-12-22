# traq-markdown

Compile a grammar once and choose the outputs for each parser. A tuple evaluates
all its outputs against one document. Spans are half-open UTF-8 byte ranges in the
original source.

```rust
use traq_markdown::{compile, v1, MessageExtractor, PlainTextRenderer};

let grammar = compile(&v1())?;
let extractor = MessageExtractor::new(Default::default())?;
let renderer = PlainTextRenderer::new(Default::default())?;
let parser = grammar.with_output((&renderer, &extractor))?;

let (text, message) = parser.parse("**hello**")?;
assert_eq!(message.message_markdown, "**hello**");
assert_eq!(text, "hello");
# Ok::<(), Box<dyn std::error::Error>>(())
```

Use `ast()` for a document or `ast().with_syntax()` to capture delimiters.
Both outputs share the same tree. A syntax document dereferences to a document
for direct calls to `renderer.render(&document)` or `extractor.extract(&document)`.

```rust
use traq_markdown::{ast, compile, v1};

let parser = compile(&v1())?.with_output((ast(), ast().with_syntax()))?;
let (document, syntax) = parser.parse_inline("**hello**")?;
let node = document.first_child().unwrap();
assert_eq!(syntax.syntax_for(node).unwrap().markers.len(), 2);
# Ok::<(), Box<dyn std::error::Error>>(())
```

Map an output to a custom result with `Output::map`. Borrowed outputs supply
their settings at preparation time. Each distinct borrowed output runs once per
parse and its result must implement `Clone + 'static`. Moving the output into
the parser supports any result type. Closures may borrow local data for as
long as the parser needs it.

```rust
use traq_markdown::{ast, compile, v1, Output};

let count = ast().map(|doc| doc.node_count());
let parser = compile(&v1())?.with_output((&count, &count))?;
drop(count);
assert_eq!(parser.parse("hello")?, (2, 2));
# Ok::<(), Box<dyn std::error::Error>>(())
```

```compile_fail
use traq_markdown::{ast, compile, v1, Output};

struct Owned(usize);
let count = ast().map(|doc| Owned(doc.node_count()));
let parser = compile(&v1()).unwrap().with_output(&count);
```

A reference embedding plan owns its original source and candidates.
Resolve a candidate to an ID or return `None` to try the next lookup.

```rust
use traq_markdown::{compile, references, v1};

let planner = compile(&v1())?.with_output(references::embedding_plan())?;
let plan = planner.parse_inline("😀 @alice")?;
drop(planner);
assert_eq!(plan.apply(|_, _| None)?, "😀 @alice");
# Ok::<(), Box<dyn std::error::Error>>(())
```

The `nodes` module exposes typed payloads. Use the individual grammar and processing crates to implement syntax rules or custom handlers.
