# traQ Markdown runtime

This package assembles the traQ Rust plugins into a WebAssembly module and
ships it for TypeScript and Go. This package also provides the typed host
bindings for the traQ processing extension. The grammar recipe comes from
[`profile-traq`](../../profiles/traq/README.md).

For browsers, import `loadRuntime(schema)` from
`@traq-flavored-markdown/runtime-traq/browser`. Other TypeScript hosts can
load `@traq-flavored-markdown/runtime-traq/parser.wasm` and pass the bytes to
`createTraqRuntime(wasmBytes, schema)` from
`@traq-flavored-markdown/runtime-traq/processing`.

Go applications can import
`github.com/traPtitech/traq-flavored-markdown/packages/runtimes/traq/go`
and call `traqruntime.NewBundledRuntime(ctx, payloads)`. Use
`traqruntime.NewRuntime(ctx, wasmBytes, payloads)` to supply the artifact yourself.

[Runnable Rust, Go, and TypeScript examples](examples/README.md) cover parsing,
grammar customization, document processing, and source spans. TypeScript also
has examples for rendering message views and planning source edits.

## Native processing

`createProcessor` accepts a grammar recipe, composition, or builder draft.

```ts
const draft = runtime.grammar(v1)
const processor = runtime.createProcessor(draft, {
  origin: 'https://q.example.test',
  whitespace: 'collapse'
})
const { context, extraction, plainText } =
  processor.process('**hello** :stamp:')
processor.dispose()
```

The processor compiles the grammar during setup. Each `process` or
`processInline` request parses once, extracts references, and renders plain
text in Wasm. Go exposes the same path through `NewProcessor(ctx, draft, options)`,
`Process`, and `ProcessInline`.

Separate extractors and plain-text renderers accept a validated document and
default to an empty origin. Use `embedReferences` in TypeScript or
`EmbedReferences` in Go with the returned embedding plan and a name resolver.

The runtime advertises the extension as `traq.processing`. The TypeScript
`supportsProcessing` property and Go `SupportsProcessing()` method report
whether the loaded artifact supports this contract. To use the bindings on
an SDK runtime, register `processingExtension` or `ProcessingExtension()`
and call `attachProcessing` or `AttachProcessing`.
