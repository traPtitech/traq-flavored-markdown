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

## Contents

| Location                                | Purpose                                    |
| --------------------------------------- | ------------------------------------------ |
| `typescript`, `go`, `kotlin`, `scripts` | Host bindings and generated contract types |

The shared [protocol crates](../protocol/crates/) define the grammar and wire
contracts used by the SDK and runtime implementations.

Generated TypeScript, Go, and Kotlin sources are committed and must be
regenerated from their Rust contracts.
Run `bun run scripts/generate-bindings.ts sdk` from the repository root to
regenerate them from the SDK parser contract.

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
Runtime owners with a framework lifecycle can call `dispose()` during teardown.

### Go

The root package `tfm` includes the traQ Wasm artifact and the v1 grammar.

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

Go SDK failures expose `*tfm.Error` with a stable `Code` and optional `Resource`,
`Path`, `Offset`, `Span`, `Phase`, `Rule`, and `PayloadType`. Use `errors.As`
to inspect them.

The SDK checks the shared parser protocol ID and reads the module's grammar
catalog. The module's own contract ID binds configured sessions to that
artifact. Bundled runtimes also check the generated contract ID during
initialization. Custom bindings can set `expectedContractId` in TypeScript
or `ExpectedContractID` in Go to require a specific artifact contract.

### Kotlin Multiplatform

Applications can depend on the [traQ runtime](../runtimes/traq/kotlin/README.md)
in `commonMain`. It brings in `jp.traq.markdown:sdk` and provides the
`withParser` entry point. Pass an immutable `Grammar` to reuse the same
parser throughout a block.

```kotlin
import jp.traq.markdown.plugins.extensions.Syntax.MATH
import jp.traq.markdown.profile.traq.v1
import jp.traq.markdown.runtime.traq.withParser

fun parseMessages(sources: List<String>) = withParser(v1.without(MATH)) {
    sources.map { parse(it) }
}
```

Use `withParser(v1) { ... }` for the complete traQ profile. To select
individual plugins, import `jp.traq.markdown.profile.traq.grammarOf` and
pass `grammarOf(CORE, MATH)` to `withParser`. The [Kotlin example](../../examples/traq/kotlin/src/commonMain/kotlin/03_grammar.kt)
compares all three grammars.

`withParser` infers the runtime type of the parser. Use `Parser<*>` in helpers
that work with any runtime. A helper that selects traQ outputs takes
`Parser<Traq>`, where `Traq` is defined in `jp.traq.markdown.runtime.traq`.

`parse(source)` and `parseInline(source)` return a validated `Document`.
The [traQ runtime](../runtimes/traq/kotlin/README.md#process-a-message-with-the-kotlin-dsl)
provides overloads that take a trailing lambda. Select outputs together
and read the selected values from the returned `ParseResult`. For example,
`parse(source) { ast(); plainText() }` provides `requireDocument()` and
`requirePlainText()`. Requiring an unselected output throws
`IllegalStateException`. Use `Origin(baseUrl)` for a link origin.

Use `parseWithSyntax` or `parseInlineWithSyntax` for a document and source
markers. Syntax ranges and error spans use Core's UTF-8 `Span` type.
Use `document.slice(span)` for syntax ranges and `parsed.syntaxFor(node)`
to look up a node in the returned document. The result is null when there are no syntax facts
for that node. Passing a node from a different snapshot is an error.
`parsed.detachedMarkers` contains markers that belong to no individual node.

Read the grammar catalog and resource limits from the runtime's top-level
`capabilities` property. Import `jp.traq.markdown.profile.traq.schema` to
build documents with the traQ schema. The [Core API](../core/README.md#kotlin-multiplatform)
supports traversal and source edits after the parser block ends.

#### Implementing a Kotlin runtime

Depend on `jp.traq.markdown:sdk` and the schemas your runtime supports.
Application code uses `jp.traq.markdown.sdk` and the runtime's DSL without
opting in. Runtime implementations opt in to `jp.traq.markdown.sdk.spi`
with `@OptIn(RuntimeImplementationApi::class)`. The Kotlin SDK works with UTF-8 and
[TFMB](../runtimes/traq/binary.md) byte arrays. The backend owns library
loading, ABI checks, memory access and cleanup of temporary buffers.

1. Define a public marker type for your runtime. Create a `RuntimeBinding<R, B>`
   with that marker as `R` and your parser backend type as `B`. Supply a
   `DocumentSchema`, the runtime's ordered payload layout and its input
   and output limits. The binding derives TFMB
   readers and writers from the [node schemas](../core/README.md#define-a-kotlin-node).
   It checks field names, types, enum labels and variant tags against the
   advertised layout before opening a backend. Use canonical node names in the
   layout. Supply `catalog` to expose a read-only snapshot of the backend's
   supported rule orders, plugins, variants and rules.
   Aliases are accepted when constructing documents and resolve to the
   canonical name before encoding. If the backend uses the
   TFMB source text flag, pass the metadata's `SourceTextLayout(kind, field)`
   as `sourceText` to `RuntimeBinding`.
2. Implement `ParserBackend`. Return owned bytes from `parse` and
   `parseWithSyntax`. Release the backend's resources in `close()`.
3. Lend a `Parser<R>` to callers with `RuntimeBinding.withParser`. Declare
   runtime-specific extensions on `Parser<R>` with your concrete marker.
   Call `binding.encodeGrammar(grammar)` to encode the selection and check
   its size before opening the backend.

```kotlin
import jp.traq.markdown.sdk.Grammar
import jp.traq.markdown.sdk.spi.ParserBackend
import jp.traq.markdown.sdk.spi.RuntimeBinding
import jp.traq.markdown.sdk.spi.RuntimeImplementationApi

class ExampleRuntime private constructor()

@OptIn(RuntimeImplementationApi::class)
internal fun parseMessages(
    binding: RuntimeBinding<ExampleRuntime, ParserBackend>,
    open: (ByteArray) -> ParserBackend,
    grammar: Grammar,
    messages: List<String>,
) = binding.withParser(open = { open(binding.encodeGrammar(grammar)) }) {
    messages.map { parse(it) }
}
```

The SDK serializes calls on each backend, decodes replies outside the lock
and closes the backend when the block exits. If opening fails, the factory
must release any resources it acquired before throwing.

When exposing your own inline DSL, keep backend creation inside a non-inline
factory. `binding.openParser` and `binding.openConsumer` return a
`BackendSession` that the factory's caller must close. Borrow its value
inside `use`, for example `session.use { it.value.parse(source) }`. Prefer
`withParser` and `withConsumer` when the binding can manage the entire scope.

For runtime-specific operations, use `binding.call(parser, request) { backend, bytes -> ... }`
on the binding that opened the parser. The binding checks request size before
calling the backend and reply size before returning to the caller. Use
`binding.checkedInput(bytes)` to check options before opening a consumer.
Call `parser.checkOpen()` before invoking a request builder. Prepare the
request before the backend call.
Borrow the backend only inside the callback and return owned bytes. Decode
the reply in the runtime after the call. For TFMR projections,
`binding.codec.decodeProjection(bytes, source, includeDocument, resultCount, includeSyntax)`
checks the requested sections and the result count. It returns the requested
document and syntax plus the ordered results. Use `binding.codec.encode(document)` for a standalone
frame. Decode custom response formats inside `decodeProtocol(context) { ... }`
to report malformed data as `ProtocolException`. Keep backend calls and
application callbacks outside that block so their own errors propagate.

For standalone processing, `RuntimeBinding.withConsumer` lends a
`DocumentConsumer` backed by a `DocumentBackend`. Its `consume(document)`
sends a standalone TFMB frame and returns the backend's bytes. Runtimes
using the shared JSON envelope can call `decodeReply` on those bytes.
See the [in-memory backend test](kotlin/src/commonTest/kotlin/jp/traq/markdown/sdk/spi/RuntimeBindingTest.kt)
for a complete example using a custom node type.

## Runtime extensions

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

TypeScript runtime failures are `MarkdownError` values with `code`, `operation`,
and optional `resource`, `path`, `offset`, `span`, `phase`, `rule`, and
`payloadType`. Invalid requests and native
domain errors leave an instance reusable. After a trap the SDK reports the failure and recreates the configured instance on the next request. A malformed response closes the session. `contract_mismatch` identifies
an artifact whose semantic contract differs from the generated SDK. The original
wire details are also retained in `cause`.

## HTML and source editing

Use `createHtmlRenderer({ configure })` from `@traq-flavored-markdown/traq/renderer`
or compose a [custom renderer](../core/README.md#typescript-and-go).

Use `grammar.withOutput(ast.withSyntax())` to collect exact source facts.
The resulting `SyntaxDocument` is an immutable document with marker spans in
UTF-8 bytes, accessed through `syntaxFor(node)` and `detachedMarkers`.

The `@traq-flavored-markdown/sdk/editor` entry point provides
`createEditingAnalyzer`. Supply the functions that classify a node as a quote,
list item, or literal block and choose list continuation markers. The analyzer
translates the source facts into UTF-16 ranges and line contexts. Pass it to
`planLineBreak` when planning a source edit. `planIndent` plans indentation edits.

For the standard traQ editing policy and semantic source regions, import
`analyzeForEditing` and `describeSource` from
`@traq-flavored-markdown/profile-traq/editor`.

## Customize a grammar

An immutable grammar pairs a named rule order with a selection of plugins.
The traQ profile exports `v1` and `grammarOf` from both
`@traq-flavored-markdown/traq` and `@traq-flavored-markdown/profile-traq`.
Use `grammarOf` to select just the plugins you need under the `traq/v1`
rule order. The SDK's `Grammar.of` also accepts other orders supported by
the target runtime.

```ts
import { Grammar } from '@traq-flavored-markdown/sdk'
import { ast, createRuntime, grammarOf, v1 } from '@traq-flavored-markdown/traq'
import {
  commonmark,
  extensions,
  traq
} from '@traq-flavored-markdown/traq/syntax'

const custom = v1.without(extensions.math).with(traq.spoiler.bang)
const coreWithMath = grammarOf(commonmark.core, extensions.math)
const coreOnly = Grammar.of('commonmark', commonmark.core)

using runtime = await createRuntime()
for (const selection of [custom, coreWithMath, coreOnly]) {
  using grammar = runtime.compile(selection)
  using parser = grammar.withOutput(ast)
  console.log(
    parser.parseInline('$x$ !!hidden!!').children.map(node => node.kind)
  )
}
```

Include `commonmark.core` to supply the text provider. The selected order
determines precedence independently of the argument order. Each constructor
merges repeated selections of the same plugin. An explicit variant wins over
an unspecified one. Two different explicit variants for one plugin cause a
construction error.

- `with(traq.spoiler)` adds the default variant or keeps the current selection.
- `with(traq.spoiler.bang)` explicitly selects `!!hidden!!` syntax.
- `without(traq.spoiler)` removes the plugin and its settings. Adding it back
  without a variant uses the runtime default.

In [Go](../../examples/traq/go/03_grammar/main.go), derive a value with
`tfm.V1().Without(extensions.SyntaxMath).With(traq.SyntaxSpoilerBang)`.
`tfm.GrammarOf(commonmark.SyntaxCore, extensions.SyntaxMath)` returns a
grammar and an error. Pass the grammar to `runtime.Compile(ctx, grammar)`.
For an explicit order use `markdown.GrammarOf("commonmark", commonmark.SyntaxCore)`
from the Go SDK.

In [Kotlin](../runtimes/traq/kotlin/README.md#select-a-grammar), use
`v1.without(MATH).with(SPOILER_BANG)`, `grammarOf(CORE, MATH)` or
`Grammar.of("commonmark", CORE)` with `withParser`.

Inspect `runtime.capabilities.catalog` in TypeScript,
`runtime.Capabilities().Catalog` in Go or `capabilities.catalog` in Kotlin
for supported rule orders and plugin variants. Numeric IDs are local to the
catalog. Store the source and your application's grammar version together,
and map the version to a grammar when reading the message.
