# markdown-output

A native runtime resolves a grammar into compiled rules and constructs
`CompiledGrammar`. An application selects the result type by composing
`Output` values. See the [traQ example](../../../../examples/traq/rust/01_process.rs)
and [standard runtime](../../../runtimes/standard/README.md).

- `compiled.with_output(&output)` prepares a parser that reads source once.
- `runtime.prepare(output)` prepares a processor that borrows a `Document`
  or `SyntaxDocument`. Passing a syntax document preserves marker identity.
- `ast().with_syntax()` requires syntax for the entire plan. A processor checks
  this requirement before evaluating the first output.

Tuples evaluate their members in order. `map` derives a value and `try_map`
preserves the source error on failure. A failure skips the remaining members.
An ordinary result can borrow external state or own a non-cloneable value.

Use `.shared()` when several members should observe the same computation.
Clones of the handle share a slot for one evaluation. Only a shared result
requires `Clone + 'static`. Preparing another parser or processor creates
an independent plan.

Use `ast().map(...)` for document transformations or `ast().with_syntax().try_map(...)`
when the transformation needs source markers. For a consumer with reusable
state, `prepared(create, evaluate)` initializes the state once during preparation
and passes it by reference with each document. Both callbacks return a
`Result` with the same error type. `Error::source()` exposes the original error.

```rust
use markdown_output::{Output, prepared};
use std::convert::Infallible;

let occurrences = prepared(
    || Ok::<_, Infallible>(String::from("hello")),
    |word, document| Ok(document.source().matches(word.as_str()).count()),
)
.shared();
let output = (&occurrences, occurrences.clone().map(|n| n > 0));
```
