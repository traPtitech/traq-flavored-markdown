# traQ Markdown runtime

This package assembles the traQ Rust plugins into a WebAssembly module and
ships it for TypeScript and Go. This package also provides the typed host
bindings for the traQ processing extension. The grammar recipe comes from
[`profile-traq`](../../profiles/traq/README.md).

Import `createRuntime` from `@traq-flavored-markdown/traq` in browsers, Node.js or Bun.
The module is compiled once. Each runtime owns its parsers and processors independently.
Use `using` or call `dispose()` when the owner is released.

Go applications import `github.com/traPtitech/traq-flavored-markdown` and call
`tfm.NewRuntime(ctx)`. Use `runtime.Compile(ctx, tfm.V1())` for the bundled
grammar. Select an output with `grammar.WithOutput(ctx, tfm.AST())`.

The [Kotlin Multiplatform binding](kotlin/README.md) uses the native C ABI on
Android, iOS, and the JVM. Its Gradle build compiles and packages the Rust
library for each requested target.

[Runnable Rust, Go, Kotlin, and TypeScript examples](../../../examples/traq/README.md)
cover parsing, grammar customization, document processing, and source spans.
Kotlin also demonstrates editing source and reparsing it. TypeScript shows how to render
message views and plan source edits.

## Process a message

```ts
import {
  ast,
  combine,
  createRuntime,
  extractMessage,
  plainText,
  v1
} from '@traq-flavored-markdown/traq'

const origin = 'https://q.example.test'
const output = combine({
  extraction: extractMessage({ origin }),
  text: plainText({ origin })
})

using runtime = await createRuntime()
using grammar = runtime.compile(v1)
using inbox = grammar.withOutput(output)
using editor = grammar.withOutput(ast.withSyntax())

const message = inbox.parse('**hello** :stamp:')
const document = editor.parseInline('**hello**')
const markers = document.syntaxFor(document.children[0]!)?.markers

using processor = runtime.prepare(output)
const title = processor.process(document)
```

`withOutput` prepares a parser for repeated calls to `parse` and `parseInline`.
The inbox parser returns only the requested native results. Select `ast` for
a validated document, or `ast.withSyntax()` for source markers on the same tree.
Both selections share one syntax document when combined. Nested combinations
evaluate each output object once per parse.

Use `ast.map(doc => doc.nodeCount)` to transform a value synchronously.
Host transforms run after the native results have been validated. They can
call another parser and can dispose their own parser. A thrown value stops
the remaining transforms and reaches the caller unchanged.

Output definitions can be shared across runtimes. A runtime owns its
grammars and processors. A grammar owns its parsers. Closing an owner releases
its children. Documents remain usable after the runtime closes.

In Go, pass the same output to `grammar.WithOutput(ctx, output)` for source
or to `runtime.Prepare(ctx, output)` for an existing document. The resulting
parser accepts `Parse` and `ParseInline`. A processor accepts
`Process(ctx, document)`. The [Go example](../../../examples/traq/go/01_process/main.go)
uses `tfm.Combine` with `tfm.PlainText` and `tfm.ExtractMessage` for both paths.

## Edit references

Reuse the grammar from the previous example. A plan keeps the exact source used
for parsing. Its resolver receives the reference kind and name and returns a UUID
or `undefined`.

```ts
import { references } from '@traq-flavored-markdown/traq'

using embed = grammar.withOutput(references.embeddingPlan)
using restore = grammar.withOutput(references.unembeddedSource)
const plan = embed.parse('Hello @alice')
const embedded = plan.apply((kind, name) =>
  kind === 'user' && name === 'alice'
    ? '00000000-0000-0000-0000-000000000001'
    : undefined
)
const restored = restore.parse(embedded)
```

In Go, select `tfm.PlanReferenceEmbedding()` and `tfm.UnembedReferences()`
with `grammar.WithOutput(ctx, output)` for the two passes.
The plan retains the original source. Use `plan.Apply(resolve)` to resolve the
candidates against that source and preserve all other bytes.

## Integrate a runtime

The [runtime ABI guide](abi.md) covers Wasm operations, native C handles and
contract identity. The [binary format](binary.md) defines document and reply frames.

The runtime advertises the extension as `traq.processing`. The TypeScript
`runtime.capabilities.extensions` list and Go `runtime.Capabilities().Processing` field report
whether the loaded artifact supports this contract. To use the bindings with
your own compatible Wasm, import `processingExtension` from
`@traq-flavored-markdown/traq/spi` and register it with the TypeScript SDK.
Select `plainText`, `extractMessage` and `references` from `@traq-flavored-markdown/traq`. In Go, `traqruntime.NewRuntimeFromWasm(ctx, wasm)`
requires the generated traQ contract ID. Use `markdown.NewRuntime` from the
Go SDK for a custom contract.
