# Standard Markdown runtime

The Rust crate `markdown-standard-runtime` provides CommonMark and a catalog
of optional extensions. Compile a grammar with `Runtime::compile` and choose
the parser's result with `with_output`.

```rust
use markdown_standard_runtime::{Runtime, ast, commonmark, plugins::extensions};

let runtime = Runtime::new();
let grammar = commonmark();
let plain = runtime.compile(&grammar)?.with_output(ast())?;

let extended = grammar.with_order("standard")?.with(extensions::math());
let math = runtime.compile(&extended)?.with_output(ast())?;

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

## Process existing documents

Use `Runtime::prepare` to apply an output to existing documents. A processor
reads the supplied tree directly. The same output definition can be used
with a parser and a processor.

```rust
use markdown_standard_runtime::{Output, Runtime, ast, commonmark};

let runtime = Runtime::new();
let count = ast().map(|document| document.node_count());
let compiled = runtime.compile(&commonmark())?;
let parser = compiled.with_output((ast().with_syntax(), &count))?;
let (document, parsed_count) = parser.parse_inline("**hello**")?;

let processor = runtime.prepare(count)?;
assert_eq!(processor.process(&document)?, parsed_count);
# Ok::<(), Box<dyn std::error::Error>>(())
```

An output that requests `ast().with_syntax()` needs a `SyntaxDocument`.
Passing a plain document returns `Error::MissingSyntax` before any output
callbacks run.

Run `cargo test -p markdown-standard-runtime` to exercise the runtime
independently of traQ.
