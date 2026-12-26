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

Custom outputs declare requirements through `Preparation` and return a
`PreparedOutput`. Composite outputs prepare and evaluate each child exactly
once in the same order. The processor creates a fresh `Evaluation` for each call.
