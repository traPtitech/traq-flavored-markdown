# traq-markdown

Compile a grammar once and choose the outputs for each parser. A tuple evaluates
all its outputs against one document. Spans are half-open UTF-8 byte ranges in the
original source.

Start with `minimal()` to choose individual plugins under the traQ order,
`commonmark()` for the full CommonMark grammar, or `v1()` for traQ defaults.
Each change returns an independent grammar.

```rust
use traq_markdown::{ast, Runtime, minimal, plugins::{commonmark, extensions}, v1};

let headings = minimal().with(commonmark::heading());
let custom = v1().without(extensions::math());
let parser = Runtime::new().compile(&headings)?.with_output(ast())?;
let document = parser.parse("# Heading")?;
assert_eq!(custom.with(extensions::math()), v1());
# Ok::<(), Box<dyn std::error::Error>>(())
```

```rust
use traq_markdown::{Runtime, ast, extract_message, plain_text, v1};

let runtime = Runtime::new();
let grammar = runtime.compile(&v1())?;
let output = (plain_text(Default::default()), extract_message(Default::default()));
let parser = grammar.with_output(&output)?;
let (text, message) = parser.parse("**hello**")?;

let processor = runtime.prepare(output)?;
let document = grammar.with_output(ast())?.parse("**hello**")?;
assert_eq!(processor.process(&document)?.0, text);
assert_eq!(message.message_markdown, "**hello**");
assert_eq!(text, "hello");
# Ok::<(), Box<dyn std::error::Error>>(())
```

Use `ast()` for a document or `ast().with_syntax()` to capture delimiters.
Both outputs share the same tree. Pass a syntax document directly to `processor.process`
to preserve its markers. If any output needs markers, the processor checks for
them before running callbacks and returns `Error::MissingSyntax` on a plain document.

```rust
use traq_markdown::{ast, Runtime, v1};

let parser = Runtime::new().compile(&v1())?.with_output((ast(), ast().with_syntax()))?;
let (document, syntax) = parser.parse_inline("**hello**")?;
let node = document.first_child().unwrap();
assert_eq!(syntax.syntax_for(node).unwrap().markers.len(), 2);
# Ok::<(), Box<dyn std::error::Error>>(())
```

Map an output to a custom result with `Output::map` or use `Output::try_map`
for a fallible transformation. Passing `&output` clones its settings when
preparing the parser or processor. Ordinary outputs evaluate independently
each time they occur in a tuple, even when you borrow the same output twice.
Results can own non-cloneable values or borrow data that outlives the parser.

```rust
use traq_markdown::{ast, Runtime, v1, Output};

struct Measurement<'a>(&'a str, usize);

let label = String::from("nodes");
let measured = ast().map(|doc| Measurement(&label, doc.node_count()));
let parser = Runtime::new().compile(&v1())?.with_output(measured)?;
let Measurement(name, count) = parser.parse("hello")?;
assert_eq!((name, count), ("nodes", 2));
# Ok::<(), Box<dyn std::error::Error>>(())
```

Use `Output::shared` to evaluate an output once per parse. Clones of the handle
reuse its result across nested tuples and maps. Each call to `shared()` creates
a separate handle. Only shared results require `Clone + 'static`.

```rust
use traq_markdown::{ast, Runtime, v1, Output};

let count = ast().map(|doc| doc.node_count()).shared();
let double = count.clone().map(|n| n * 2);
let parser = Runtime::new().compile(&v1())?.with_output((count, double))?;
assert_eq!(parser.parse("hello")?, (2, 4));
assert_eq!(parser.parse_inline("hello")?, (1, 2));
# Ok::<(), Box<dyn std::error::Error>>(())
```

```compile_fail
use traq_markdown::{ast, Output};

struct Owned(usize);
let count = ast().map(|doc| Owned(doc.node_count())).shared();
```

A reference embedding plan owns its source and the ranges of unresolved names.
`plan.candidates()` iterates the possible lookups in resolution order.
Resolve a candidate to an ID or return `None` to try the next lookup.

```rust
use traq_markdown::{Runtime, references, v1};

let planner = Runtime::new().compile(&v1())?.with_output(references::embedding_plan())?;
let plan = planner.parse_inline("😀 @alice")?;
drop(planner);
assert_eq!(plan.apply(|_, _| None)?, "😀 @alice");
# Ok::<(), Box<dyn std::error::Error>>(())
```

The `nodes` module exposes typed payloads. Use the individual grammar and processing crates to implement syntax rules or custom handlers.
