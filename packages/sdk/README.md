# Markdown runtime SDK

The SDK provides grammar configuration, parsing, and typed output selection.
TypeScript and Go load a compatible Wasm module. Kotlin Multiplatform
delegates calls to a backend provided by the runtime. [The traQ runtime](../runtimes/traq/README.md)
supplies the engine and matching AST contracts.

- Gradle project: `jp.traq.markdown:sdk`
- npm: `@traq-flavored-markdown/sdk`
- Go SDK package: `github.com/traPtitech/traq-flavored-markdown/packages/sdk/go`

For traQ HTML, styles, and editor policy, see the [traQ profile](../profiles/traq/README.md).
For native extraction and plain-text rendering, see the [traQ runtime](../runtimes/traq/README.md).

See [Public API and runtime integration](../../docs/public-api.md) for the
supported extension points and language-specific ownership rules.

## Contents

| Location                                | Purpose                                    |
| --------------------------------------- | ------------------------------------------ |
| `typescript`, `go`, `kotlin`, `scripts` | Host bindings and generated contract types |

The [grammar crate](../core/crates/grammar/README.md) resolves syntax selections.
The shared [protocol crates](../protocol/crates/) define the wire contracts
used by the SDK and runtime implementations.

Generated TypeScript, Go, and Kotlin sources are committed and must be
regenerated from their Rust contracts.
Run `bun run scripts/generate-bindings.ts sdk` from the repository root to
regenerate them from the SDK parser contract.

## Choose an input

Build an output from options once. A compiled grammar prepares a parser for
Markdown source. A runtime prepares a processor for documents that already
have a tree. Both paths return the type selected by the same output.

| Binding                                                                  | Parse Markdown                    | Process an existing document   |
| ------------------------------------------------------------------------ | --------------------------------- | ------------------------------ |
| [TypeScript](../../examples/traq/typescript/01_process.ts)               | `grammar.withOutput(output)`      | `runtime.prepare(output)`      |
| [Go](../../examples/traq/go/01_process/main.go)                          | `grammar.WithOutput(ctx, output)` | `runtime.Prepare(ctx, output)` |
| [Kotlin](../../examples/traq/kotlin/src/commonMain/kotlin/01_process.kt) | `grammar.withOutput(output)`      | `runtime.prepare(output)`      |
| [Rust](../../examples/traq/rust/01_process.rs)                           | `grammar.with_output(&output)`    | `runtime.prepare(output)`      |

Call `parse` with source or `process` with the original document. In Go,
pass the context first to `Parse` or `Process`. A processor respects the
grammar used to create the tree. If an output needs syntax markers, capture
them during parsing and pass the resulting syntax document to the processor.
Supplying a plain document then reports `missing_syntax` before callbacks run.

Reusing the same output within a combination evaluates it once per call.
Transforms share that result. Treat it as read-only and copy any collection
that needs sorting or mutation. TypeScript freezes the entire extraction
result, including embedded references and their arrays.
In Rust, use [`.shared()`](../core/crates/output/README.md) to opt in.
Host transformations run after the native results have been validated.
A failed transformation stops the remaining steps. The next call starts fresh.

## Parse Markdown

Applications can [select syntax](#customize-a-grammar) before opening a
runtime. The bundled traQ runtime supplies the matching node contracts.
Compile a grammar once and reuse it across parsers and documents.

### TypeScript

```ts
import { ast, createRuntime, v1 } from '@traq-flavored-markdown/traq'

using runtime = await createRuntime()
using grammar = runtime.compile(v1)
using parser = grammar.withOutput(ast)
const document = parser.parse('**hello** :stamp:')

for (const node of document.walk()) {
  console.log(node.kind, document.source.slice(node.span))
}
```

`parseInline` returns inline roots. Use `combine` to compute several outputs
from one parse. See the [processing example](../../examples/traq/typescript/01_process.ts).
`Output.map` accepts synchronous transformations. Await asynchronous work
after `parse` or `process` returns.

Runtime owners with a framework lifecycle can call `dispose()` during teardown.

For `ast.withSyntax()`, pass a document parsed with syntax by this SDK.
The processor accepts syntax from other runtime instances and preserves it
across schema validation. Custom syntax formats report `invalid_document`.
Use `ast` to process the tree independently of its syntax format.

### Go

The root package `tfm` includes the traQ Wasm artifact and all three bundled grammars.

```go
import (
    "context"
    "fmt"

    "github.com/traPtitech/traq-flavored-markdown"
    traq "github.com/traPtitech/traq-flavored-markdown/packages/plugins/traq/go"
)

func printStamps(ctx context.Context, source string) error {
    runtime, err := tfm.NewRuntime(ctx)
    if err != nil {
        return err
    }
    defer runtime.Close()

    grammar, err := runtime.Compile(ctx, tfm.V1())
    if err != nil {
        return err
    }

    parser, err := grammar.WithOutput(ctx, tfm.AST())
    if err != nil {
        return err
    }

    document, err := parser.Parse(ctx, source)
    if err != nil {
        return err
    }

    for node := range document.Nodes() {
        stamp, ok, err := tfm.PayloadAs[traq.Stamp](node)
        if err != nil {
            return err
        }

        if ok {
            fmt.Println(stamp.Literal)
        }
    }

    return nil
}
```

Go 1.27 supports the type parameters on `WithOutput` and `Map`.
`tfm.AST()` selects a read-only document. Navigate in preorder with
`Nodes` or use `Children`, `Parent`, and `NextSibling`. Spans use UTF-8 byte
offsets in the original source, including a leading BOM, CRLF, and NUL.
`tfm.AST().WithSyntax()` selects a `SyntaxDocument` that also provides
`SyntaxFor(node)` and `DetachedMarkers()`.

Use [`tfm.Combine`](../../examples/traq/go/01_process/main.go) for multiple results.
`tfm.AST().Map(func(doc tfm.Document) (int, error) { return doc.NodeCount(), nil })`
selects the node count. Each output runs once per parse, including shared inputs.
Host callbacks run after Wasm validation and outside the grammar lock. A callback
error stops evaluation and returns the original error with the zero value of the
result type.

Each compiled grammar serializes its Wasm calls. Compile separate grammars for
parallel execution. After cancellation or a trap the SDK restores the configured
instance on demand. Closing a parser releases its plan, closing a grammar releases
its parsers, and closing the runtime releases all sessions. Documents stay usable.

Use `errors.As` to inspect a Go SDK failure as `*tfm.Error`. Its `Code` identifies
the failure and `Operation` names the public call. Resource errors include
`Resource` and `Limit`, with `Actual` when measured. Location and rule diagnostics
can include `Path`, `NodePath`, `Offset`, `Span`, `Phase`, `Rule`, and `PayloadType`.
Use `errors.Unwrap` to inspect the underlying cause.

The SDK checks the shared parser protocol ID and reads the module's grammar
catalog. The module's own contract ID binds configured sessions to that
artifact. Bundled runtimes also check the generated contract ID during
initialization. Custom bindings can set `expectedContractId` in TypeScript
or `ExpectedContractID` in Go to require a specific artifact contract.

### Kotlin Multiplatform

Add the [traQ runtime](../runtimes/traq/kotlin/README.md#use-from-another-project)
to `commonMain`. It includes `jp.traq.markdown:sdk`. Compile the grammar once
and select the result type with `withOutput`.

```kotlin
import jp.traq.markdown.profile.traq.v1
import jp.traq.markdown.runtime.traq.withRuntime
import jp.traq.markdown.sdk.ast

fun parseMessages(sources: List<String>) =
    withRuntime { runtime ->
        val grammar = runtime.compile(v1)
        val parser = grammar.withOutput(ast)
        sources.map(parser::parse)
    }
```

`grammar.withOutput(output)` prepares a `Parser<T>` for an `Output<T>`.
Both `parse(source)` and `parseInline(source)` return `T`. Select `ast` for a `Document`,
`ast.withSyntax()` for a `SyntaxDocument`, or `ast.map { it.nodeCount }`
for an `Int`. Use [`combine`](../runtimes/traq/kotlin/README.md#process-messages)
to compute several results in a single parse.

A `SyntaxDocument` is a `Document`. Read its source markers with
`document.syntaxFor(node)` and `document.detachedMarkers`. A node without
syntax facts returns `null`. A node from another document raises
`IllegalArgumentException`. Use `document.slice(span)` for UTF-8 byte ranges.

`withRuntime` closes the runtime and its handles on exit. Documents remain
available for [traversal and source edits](../core/README.md#kotlin-multiplatform).
For a long-lived runtime, call `createRuntime()` and close it during teardown.

#### Implementing a Kotlin runtime

Depend on `jp.traq.markdown:sdk` and the schemas your runtime supports.
Opt in to `jp.traq.markdown.sdk.spi.RuntimeImplementationApi` in the runtime
implementation. Application code can use the public parser API directly.

Create a `RuntimeBinding` with a `DocumentSchema`, the ordered payload
layout and byte limits. The binding checks canonical node names and field
shapes against the [node schemas](../core/README.md#define-a-kotlin-node).
Supply `sourceText = SourceTextLayout(kind, field)` for a source-backed
payload field and `catalog` for a read-only grammar catalog. Share this
binding across independent runtime sessions.

```kotlin
import jp.traq.markdown.sdk.Grammar
import jp.traq.markdown.sdk.ast
import jp.traq.markdown.sdk.spi.GrammarBackend
import jp.traq.markdown.sdk.spi.RuntimeBinding
import jp.traq.markdown.sdk.spi.RuntimeImplementationApi

@OptIn(RuntimeImplementationApi::class)
internal fun parseMessages(
    binding: RuntimeBinding,
    open: (ByteArray) -> GrammarBackend,
    grammar: Grammar,
    sources: List<String>,
) = binding.openRuntime().use { session ->
    val compiled = session.openGrammar { open(binding.encodeGrammar(grammar)) }
    val parser = compiled.withOutput(ast)
    sources.map(parser::parse)
}
```

Implement `GrammarBackend` for one compiled grammar. Both parse methods
accept UTF-8 source and a parse mode. Return owned bytes in the
[binary format](../runtimes/traq/binary.md). Use TFMB for `parse` and
TFMR with a document and syntax markers for `parseWithSyntax`.
Return engine errors in the shared JSON envelope. Release native resources
in `close()` and clean up partially opened handles if the factory fails.
If a factory closes its parent before returning a backend, the SDK closes
the returned backend and fails the operation with `IllegalStateException`.

- For native outputs, implement `GrammarBackend.prepare(options)`. The SDK
  supplies the selected document and syntax flags and ordered jobs once.
  The returned `PreparedBackend` accepts each source and mode and returns
  a TFMR reply with the requested sections and ordered JSON results.
- Use `binding.output(request, decode)` for a stateless job. For a batch
  over existing documents, call `session.prepare(output, ::openProcessor)`.
  The factory receives the jobs once. Its `DocumentBackend` accepts a TFMB
  frame on each call and returns a TFMR reply containing just the results.
- For a standalone operation, use `session.openConsumer { ... }` with a
  `DocumentBackend`. The returned `DocumentConsumer` sends a standalone TFMB
  frame from `consume(document)`. Its `output(request, decode)` method
  binds a job to that session. Use `decodeReply` for a JSON envelope.

The SDK serializes parsing and reply validation per grammar. Keep result
decoders free of application callbacks. The SDK runs `map` and `combine`
callbacks after releasing the grammar lock. A malformed parse reply raises
`ProtocolException` and closes the affected grammar and its parsers.

See the [in-memory backend test](kotlin/src/commonTest/kotlin/jp/traq/markdown/sdk/spi/RuntimeBindingTest.kt)
for a custom schema and the [traQ runtime](../runtimes/traq/kotlin/src/commonMain/kotlin/jp/traq/markdown/runtime/traq/Sessions.kt)
for native factories.

## Runtime extensions

The TypeScript `Runtime` interface in `@traq-flavored-markdown/sdk` covers
compilation, processing, capabilities and disposal. Use it for application
parameters that accept either bundled or custom runtimes. The `RuntimeImplementation`
interface from `@traq-flavored-markdown/sdk/spi` extends it with a schema and
extension sessions. Import `processingExtension` from
`@traq-flavored-markdown/traq/spi` to register the traQ bindings.

Go runtime authors use `markdown.NativeOutput` for projections and
`(*markdown.Runtime).OpenExtension` for standalone sessions. Both use contract
types from `packages/sdk/go/spi`. Applications using `tfm` receive a runtime
with the traQ bindings already registered.

A module can advertise named extension contracts in its `extensions` metadata.
Each host binding supplies its extension name, contract ID, and export signatures
to `createRuntime(bytes, schema, { extensions })` from `@traq-flavored-markdown/sdk/spi` or
`markdown.NewRuntime(ctx, wasm, options)` in Go. The Go SDK accepts a
`markdown.RuntimeOptions` value with `Payloads` and `Extensions`.
The module declares the optional source-backed string field in its `sourceText`
metadata. The SDK checks the field against the TFMB layout at startup.
Use `supportsExtension` or `runtime.Capabilities().Supports(extension)` to check availability.
An unavailable extension leaves the parser usable.

`openExtension` and `OpenExtension` configure an independent session.
Give the session an operation descriptor and a response decoder. Use
`session.call` in TypeScript or `spi.CallExtension` from `packages/sdk/go/spi` in Go.
Use `spi.CallDocument` for Go operations with a document input. The SDK
encodes the document using the negotiated binary layout. The runtime can reuse a
parsed document's validated frame across calls. JSON remains available for
configuration, errors, and projection results.

Extension decoders receive owned results and can call the same session again.
A decoder failure leaves the session available for subsequent requests.

TypeScript runtime failures are `MarkdownError` values with `code`, `operation`,
and optional `resource`, `path`, `offset`, `span`, `phase`, `rule`, and
`payloadType`. Invalid requests and native
domain errors leave an instance reusable. After a trap the SDK reports the failure and recreates the configured instance on the next request. A malformed response envelope or binary frame closes the session. `contract_mismatch` identifies
an artifact whose semantic contract differs from the generated SDK. The original
wire details are also retained in `cause`.

## HTML and source editing

Use `createHtmlRenderer({ plugins })` from `@traq-flavored-markdown/traq/renderer`
for standalone HTML. Use [message outputs](../profiles/traq/README.md#render-a-message)
to share link decisions across views, select DOM or Trusted Types serialization,
or compose a [custom renderer](../core/README.md#typescript-and-go).

Use `grammar.withOutput(ast.withSyntax())` to collect exact source facts.
The resulting `SyntaxDocument` is an immutable document with marker spans in
UTF-8 bytes, accessed through `syntaxFor(node)` and `detachedMarkers`.
In TypeScript, narrowing a marker to `kind === 'prefix'` gives it required
`columns` and `text` fields. The editor consumes the same core marker type.

The [editor core](../editor/core) package
(`@traq-flavored-markdown/editor-core`) provides `createEditingAnalyzer`.
Supply functions that classify a node as a quote, list item or literal block
and choose list continuation markers. The analyzer translates the source facts
into UTF-16 ranges and line contexts. The [editing example](../../examples/traq/typescript/05_edit.ts)
passes a callback that parses and analyzes the current text to `planLineBreak`.
Use `planIndent` to plan indentation edits.

For traQ editing policy and semantic source regions, import `analyzeForEditing`
and `describeSource` from `@traq-flavored-markdown/editor-traq`. The same entry
point exports `createMarkdownServices({ parser, renderer })`. Pass a parser
configured with `ast.withSyntax()` and `renderers.standard` from
`const renderers = createMessageRenderers({ serialize: dom() })` to connect source analysis and
previews to the [browser editor](../editor/engine) or its
[Vue adapter](../editor/vue/README.md).

## Customize a grammar

An immutable grammar pairs a named rule order with a selection of plugins.
The traQ profile provides three starting points.

| TypeScript and Kotlin | Go                 | Rule order   | Selection                                                |
| --------------------- | ------------------ | ------------ | -------------------------------------------------------- |
| `minimal`             | `tfm.Minimal()`    | `traq/v1`    | Text, blank lines and paragraphs                         |
| `commonmark`          | `tfm.CommonMark()` | `commonmark` | All CommonMark features, including HTML                  |
| `v1`                  | `tfm.V1()`         | `traq/v1`    | CommonMark without HTML, plus extensions and traQ syntax |

TypeScript exports these values and `grammarOf` from both
`@traq-flavored-markdown/traq` and `@traq-flavored-markdown/profile-traq`.
Use `grammarOf` to select just the plugins you need under the `traq/v1`
rule order. The SDK's `Grammar.of` also accepts other orders supported by
the target runtime.

```ts
import {
  ast,
  commonmark,
  createRuntime,
  minimal,
  v1
} from '@traq-flavored-markdown/traq'
import {
  commonmark as commonmarkSyntax,
  extensions,
  traq
} from '@traq-flavored-markdown/traq/syntax'

const custom = v1
  .without(extensions.math)
  .with(traq.spoiler({ delimiter: '!!' }))
const coreWithMath = minimal.with(extensions.math)
const coreWithEmphasis = minimal.with(commonmarkSyntax.emphasis)

using runtime = await createRuntime()
for (const selection of [
  minimal,
  coreWithEmphasis,
  coreWithMath,
  commonmark,
  custom
]) {
  using grammar = runtime.compile(selection)
  using parser = grammar.withOutput(ast)
  console.log(
    parser
      .parseInline('$x$ !!hidden!! **bold**')
      .children.map(node => node.kind)
  )
}
```

The named order determines rule precedence independently of argument order.
`minimal` treats `**bold**` as text. Adding `commonmarkSyntax.emphasis`
turns it into a `commonmark.strong` node. Selecting `commonmarkSyntax.link`
or `commonmarkSyntax.image` automatically enables their shared reference
definitions. Start from `minimal` or `v1` to add extensions such as math,
which require the `traq/v1` order in the bundled runtime. To keep an existing
selection, use `commonmark.withOrder(v1.order).with(extensions.math)`.
Compilation identifies the plugin and the first rule missing from the order,
including rules supplied by shared providers. Diagnostic indices refer to
the configuration's plugin list in UTF-16 code unit order.

Order, plugin and explicit variant names must be nonempty. The runtime
resolves names against its catalog at compilation.
Each constructor merges repeated selections of the same plugin. An explicit
variant wins over an unspecified one. Two different explicit variants for one
plugin cause a construction error.

- `with(traq.spoiler())` adds the default variant or keeps the current selection.
- `with(traq.spoiler({ delimiter: '!!' }))` explicitly selects `!!hidden!!` syntax.
- `without(traq.spoiler())` removes the plugin and its settings. Adding it back
  without a variant uses the runtime default.

In [Go](../../examples/traq/go/03_grammar/main.go), `Derive` applies options
in order to a copy of the base grammar. A later explicit variant replaces
an earlier one. Reuse a slice of `tfm.GrammarOption` with `base.Derive(options...)`.

```go
grammar, err := tfm.CommonMark().Derive(
    tfm.WithOrder(tfm.V1().Order()),
    tfm.WithPlugin(extensions.SyntaxMath),
    tfm.WithoutPlugin(commonmark.SyntaxEmphasis),
)
if err != nil {
    return err
}
```

`tfm.GrammarOf(commonmark.SyntaxCore, extensions.SyntaxMath)` returns a
grammar and an error. Pass the grammar to `runtime.Compile(ctx, grammar)`.
For an explicit order use `markdown.GrammarOf("commonmark", commonmark.SyntaxCore)`
from the Go SDK.

In [Kotlin](../runtimes/traq/kotlin/README.md#select-a-grammar), use
`minimal.with(Syntax.spoiler(SpoilerOptions(delimiter = SpoilerDelimiter.BANG)))`,
`grammarOf(CORE, MATH)` or
`Grammar.of("commonmark", CORE)` with `runtime.compile`. Use `withOrder` to change precedence while preserving the selected variants.

Inspect `runtime.capabilities.catalog` in TypeScript,
`runtime.Capabilities().Catalog` in Go or `capabilities.catalog` in Kotlin
for supported rule orders and plugin variants. Numeric IDs are local to the
catalog. Store the source and your application's grammar version together,
and map the version to a grammar when reading the message.
