# Examples

Run `bun install --frozen-lockfile` and `bun run build` at the repository root to
prepare the TypeScript packages and Wasm. The Rust examples use the native crates.

| Example      | What it shows                                                              | TypeScript                                | Go                                | Rust                                |
| ------------ | -------------------------------------------------------------------------- | ----------------------------------------- | --------------------------------- | ----------------------------------- |
| `00_parse`   | Parse blocks and inline Markdown. Read source spans and a typed node.      | [00_parse.ts](typescript/00_parse.ts)     | [00_parse.go](go/00_parse.go)     | [00_parse.rs](rust/00_parse.rs)     |
| `01_process` | Collect attachment IDs and render plain text from a single parse.          | [01_process.ts](typescript/01_process.ts) | [01_process.go](go/01_process.go) | [01_process.rs](rust/01_process.rs) |
| `02_render`  | Generate standard and condensed HTML with attachment cards.                | [02_render.ts](typescript/02_render.ts)   |                                   |                                     |
| `03_grammar` | Remove math from the traQ profile or add math to a new CommonMark grammar. | [03_grammar.ts](typescript/03_grammar.ts) | [03_grammar.go](go/03_grammar.go) | [03_grammar.rs](rust/03_grammar.rs) |
| `04_syntax`  | Recover the exact content and delimiters of strong emphasis.               | [04_syntax.ts](typescript/04_syntax.ts)   | [04_syntax.go](go/04_syntax.go)   | [04_syntax.rs](rust/04_syntax.rs)   |
| `05_edit`    | Plan a line break that continues an ordered list inside a quote.           | [05_edit.ts](typescript/05_edit.ts)       |                                   |                                     |

Start with `00_parse` to see the basic flow. To run another example from the
repository root, substitute its numbered name in the corresponding command.

```sh
bun run packages/runtimes/traq/examples/typescript/00_parse.ts
go -C packages/runtimes/traq/examples/go run 00_parse.go
cargo run -p traq-markdown-example --bin 00_parse
```

The TypeScript and Go `03_grammar` examples also list the plugins from the loaded
Wasm's catalog. Their [TypeScript setup](typescript/runtime.ts) and [Go setup](go/internal/example/runtime.go)
show how to supply the application’s node definitions when opening the runtime.
The Go programs accept `-wasm /absolute/path/to/parser.wasm` after the example filename.

Run every example with `bun run --cwd packages/runtimes/traq examples`.
Use `example:ts`, `example:go`, or `example:rust` in place of `examples` to run
one language's programs.
