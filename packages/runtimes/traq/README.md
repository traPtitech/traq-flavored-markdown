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

## Document transport

The Wasm and C APIs exchange [binary documents](binary.md). Node IDs index the
preorder table and the optional syntax section. The runtime publishes the
ordered payload layout with its contract metadata. See the [measurements](binary.md#measurements)
for the change in transfer size and parsing time.

### Prepared outputs in the Wasm processing extension

One Wasm instance owns a compiled grammar. Each host parser keeps an immutable
copy of its output settings and a positive signed 32-bit ID within that grammar.
The host serializes calls on the instance through response validation.

1. `prepare_parser(id)` takes `{"ast":true,"syntax":true,"jobs":[{"kind":"plainText","options":{}}]}`
   as UTF-8 JSON. A successful preparation installs the plan and returns the
   contract ID. A failed replacement leaves the previous plan usable.
2. `parse_prepared(id, mode)` takes raw Markdown and returns a
   [TFMR reply](binary.md#composite-reply). On `not_configured` after eviction
   or instance recovery, prepare the same ID again and retry once.
3. `drop_parser(id)` consumes an empty input and releases the cached plan.
   Dropping an evicted plan succeeds. A successful grammar configuration
   replaces the entire cache.

For existing documents, use a separate instance. `configure_processor()` takes
the ordered jobs with both document flags set to false. Each `process()` call
takes one TFMB frame and returns a TFMR reply containing only the results.
The host keeps the original document and any matching syntax markers.

Each plan supports 256 distinct native job configurations. Repeated settings
share a prepared consumer and retain their requested positions in the results.
Exceeding the limit reports `resource_limit` for `projection_jobs` at the first
excess job. The same limit applies to one-shot Wasm projections and prepared C parsers.

The cache retains the most recently used plans up to 32 entries, 1 MiB of
total request sizes and 256 summed distinct-job counts. The host can retain
more parsers since each parser owns the settings needed for recovery.

## Native C ABI

Build the native static and dynamic libraries from the repository root with
`cargo build --locked --profile native -p traq-markdown-c-api`. The library name
is `traq_markdown`. The [C header](include/traq_markdown.h) and
[C example](crates/c-api/tests/smoke.c) describe the API and its ownership rules.
The native profile enables unwinding so entry points can report caught panics
as `internal_error`. The workspace's regular release profile aborts on panic.

1. Compare `TFM_ABI_ID` from the C header with the NUL-terminated string from
   `tfm_abi_id()` using `strcmp`. Stop with an ABI mismatch error if the IDs
   differ. For a dynamically loaded library, first require the `tfm_abi_id`
   symbol. After a match, call `tfm_contract()` to read `contractId`, the
   grammar catalog and limits. Bindings built for a specific wire contract
   must check `contractId` before opening any handle.
2. Call `tfm_grammar_create(NULL, 0, &grammar)` for traQ v1. For a custom grammar,
   pass the UTF-8 bytes and length of a rule order and plugin selection.
   For text, blank lines and paragraphs only, use
   `{"order":"commonmark","plugins":[{"plugin":"commonmark/core"}]}`.
   Success returns `{"ok":null}` and writes a new handle. Failure clears the handle.
3. Pass the grammar, a Markdown byte range and either `TFM_MODE_DOCUMENT` or
   `TFM_MODE_INLINE` to `tfm_parse` for a standalone document or to
   `tfm_parse_with_syntax` for a document with syntax. Both accept raw UTF-8
   including embedded NUL bytes. Spans count UTF-8 bytes.
4. Read exactly `buffer.len` bytes from `buffer.data`. Standalone documents
   start with `TFMB`. Syntax and projection replies start with `TFMR`.
   JSON responses contain one `ok` or `error` field.
   Release each buffer once with `tfm_buffer_free(buffer)`, including errors and
   responses from creation and contract queries.
5. After all calls using the grammar finish, release it once with
   `tfm_grammar_free(grammar)`. Results remain valid until individually freed.

### Prepare and reuse a parser

To request several results from one parse, call
`tfm_parser_create(grammar, options, options_len, &parser)` with UTF-8 JSON
options such as

```json
{
  "ast": true,
  "syntax": true,
  "jobs": [
    { "kind": "plainText", "options": {} },
    { "kind": "extract", "options": { "origin": "https://q.example.test" } },
    { "kind": "planReferenceEmbedding" },
    { "kind": "unembedReferences" }
  ]
}
```

Creation validates the options and returns `{"ok":null}` with an independent
parser handle. Failure clears the handle. Each parser keeps its compiled
grammar and output settings, so the caller can free the grammar after preparation.

Call `tfm_parse_prepared(parser, source, source_len, mode)` with raw Markdown
as often as needed. The runtime parses once per call and returns the JSON results
array in job order in the last section of a [TFMR reply](binary.md#composite-reply).
An empty job list returns `[]`. Set `ast` to include
the document. The optional `syntax` flag requires `ast: true` and adds source
facts for the same document. All operations use the limits reported by
`tfm_contract()`, including separate bounds for request bytes, Markdown source
bytes and serialized response bytes.

All native handles support concurrent reads. Inputs are borrowed until the
call returns. Release the parser once with `tfm_parser_free(parser)` after all
calls using that parser finish.

### Process an existing document

Call `tfm_processor_create(options, options_len, &processor)` with the same
ordered jobs and both `ast` and `syntax` set to false. Pass a standalone
[TFMB](binary.md) document to `tfm_process(processor, document, document_len)`.
The processor evaluates the supplied tree and returns just the results section
of a TFMR reply. The host retains the original tree and any syntax records.
Release the handle with `tfm_processor_free(processor)` after its last call.

### ABI and wire identity

`TFM_ABI_ID` is the SHA-256 of the C declarations generated from the Rust FFI.
`tfm_abi_id()` uses the C calling convention and returns a pointer valid for the
lifetime of the loaded library. Use it before calling any operation that passes
or returns `TfmBuffer`.

`contractId` is the SHA-256 of the wire contract for the native operations,
including the frame definition, payload layouts, request and response schemas,
node contracts, grammar catalog and native limits. Exchange frames within a
single build.

### Extract or render an existing AST

Use `tfm_extract` and `tfm_render` when the caller already has a document.
Pass the `data` and `len` of a successful `tfm_parse` buffer directly. Each
consumer validates the standalone frame and borrows it until the call returns.
Keep the buffer alive until all readers finish. For multiple results from raw Markdown,
`tfm_parse_prepared` avoids the AST round trip.

| Create a handle        | Example options                                               | Operation     | Value of `ok`                                               |
| ---------------------- | ------------------------------------------------------------- | ------------- | ----------------------------------------------------------- |
| `tfm_extractor_create` | `{"origin":"https://q.example.test"}`                         | `tfm_extract` | `messageMarkdown`, `attachments`, `citations`, `references` |
| `tfm_renderer_create`  | `{"origin":"https://q.example.test","whitespace":"preserve"}` | `tfm_render`  | Plain text string                                           |

Each create function accepts `(NULL, 0)` for the default options. An empty
`origin` leaves traQ URLs as text. The renderer defaults to `"collapse"` for
whitespace. For example, given the AST for `**hello**`, extraction keeps
`**hello**` in `messageMarkdown` and rendering returns `"hello"`.

Each handle owns its configuration and can be shared across threads. After
its last call completes, release it with `tfm_extractor_free` or
`tfm_renderer_free`. The same buffer ownership rules apply to all three
handle types.

## Process a message

```ts
import { ast, combine, createRuntime, v1 } from '@traq-flavored-markdown/traq'

using runtime = await createRuntime()
const origin = 'https://q.example.test'
const grammar = runtime.compile(v1)
const extraction = runtime.createMessageExtractor({ origin })
const text = runtime.createPlainTextRenderer({ origin })
const inbox = grammar.withOutput(combine({ extraction, text }))
const editor = grammar.withOutput(ast.withSyntax())

const message = inbox.parse('**hello** :stamp:')
const document = editor.parseInline('**hello**')
const markers = document.syntaxFor(document.children[0]!)?.markers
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

Create native outputs in the same runtime as the grammar. Preparing the parser
captures the options, so disposing the original renderer or extractor leaves
the parser usable. Disposing a grammar releases all its parsers. The runtime
owns all grammars and standalone processors.

In Go, use `grammar.WithOutput(ctx, tfm.Combine(renderer, extractor, newMessage))`.
The constructor receives the text and extraction and returns `(Message, error)`.
Both `parser.Parse(ctx, source)` and `parser.ParseInline(ctx, source)` then return
`(Message, error)`. Combine with `tfm.AST().WithSyntax()` to include source markers.

For an existing AST, TypeScript renderers and extractors also accept a
validated document directly. In Go, use `renderer.Render(ctx, document)` and
`extractor.Extract(ctx, document)` with any compatible runtime.
Extractors and plain-text renderers default to an empty origin.

## Edit references

A plan keeps the exact source used for parsing. Its resolver receives the reference
kind and name and returns an ID or `undefined`.

```ts
import { references } from '@traq-flavored-markdown/traq'

const embed = grammar.withOutput(references.embeddingPlan)
const restore = grammar.withOutput(references.unembeddedSource)
const plan = embed.parse(source)
const embedded = plan.apply(resolve)
const restored = restore.parse(embedded)
```

In Go, select `tfm.PlanReferenceEmbedding()` and `tfm.UnembedReferences()`
with `grammar.WithOutput(ctx, output)` for the two passes.
The plan retains the original source. Use `plan.Apply(resolve)` to resolve the
candidates against that source and preserve all other bytes.

The runtime advertises the extension as `traq.processing`. The TypeScript
`runtime.capabilities.extensions` list and Go `runtime.Capabilities().Processing` field report
whether the loaded artifact supports this contract. To use the bindings with
your own compatible Wasm, register `processingExtension` with the TypeScript
SDK and call `attachProcessing`. In Go, `traqruntime.NewRuntimeFromWasm(ctx, wasm)`
requires the generated traQ contract ID. Use `markdown.NewRuntime` from the
Go SDK for a custom contract.
