# Public API and runtime integration

Choose the entry point by the work your code owns.

| Task                                              | Entry point             | Example                                                                                                                                                                                                                   |
| ------------------------------------------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Parse messages, render text or extract references | Bundled traQ runtime    | [TypeScript](../examples/traq/typescript/01_process.ts), [Go](../examples/traq/go/01_process/main.go), [Rust](../examples/traq/rust/01_process.rs), [Kotlin](../examples/traq/kotlin/src/commonMain/kotlin/01_process.kt) |
| Select plugins or change a grammar                | Grammar and plugin APIs | [Custom grammar](../examples/traq/typescript/03_grammar.ts)                                                                                                                                                               |
| Derive or combine results                         | Output API              | [Reusable Rust consumer](../examples/traq/rust/07_custom_output.rs)                                                                                                                                                       |
| Connect a runtime, codec or native extension      | Runtime SPI             | [SDK integration guide](../packages/sdk/README.md#runtime-extensions)                                                                                                                                                     |

## Application and extension APIs

Applications own the lifetime of a runtime. Compile a grammar once, choose
outputs for each parser and reuse it across messages. For existing documents,
prepare a processor with the same output definition. Use the syntax-aware AST
when a transformation needs source markers.

Use `map` for a synchronous transformation. Combine output definitions to
share one parse. For example, a TypeScript application can compute a summary
from the same plain text it displays.

```ts
import {
  combine,
  createRuntime,
  plainText,
  v1
} from '@traq-flavored-markdown/traq'

const text = plainText()
const summary = combine({
  text,
  preview: text.map(value => Array.from(value).slice(0, 80).join(''))
})

using runtime = await createRuntime()
using grammar = runtime.compile(v1)
using parser = grammar.withOutput(summary)
const message = parser.parse('**Release notes**')
```

The execution plan belongs to the library. The following differences reflect
the ownership and error handling conventions of each language.

| Language   | Compose outputs                                | Reuse one computation within a call  | Lifetime and errors                            |
| ---------- | ---------------------------------------------- | ------------------------------------ | ---------------------------------------------- |
| TypeScript | `combine({ ... })` and `.map()`                | Reuse an output object               | `using` or `dispose()`, synchronous exceptions |
| Rust       | Tuples, `.map()` and `.try_map()`              | Clone or borrow a `.shared()` handle | Owned values, `Result` and `Error::source()`   |
| Go         | `tfm.Combine` and `.Map`                       | Reuse the output definition          | Context, explicit errors and `Close()`         |
| Kotlin     | `combine` with an assembly function and `.map` | Reuse the output definition          | `withRuntime` and exceptions                   |

In TypeScript, Go and Kotlin, the runtime owns its grammars and processors.
Each grammar owns its parsers. Closing an owner releases the execution plans
of all its descendants, including their references to host transformations.
Closing one parser leaves its siblings usable. Documents and reusable output
definitions have independent lifetimes.

A transformation can close its owner. Once host evaluation has started,
the current call can finish its remaining transformations. Subsequent calls
on a closed handle report a disposed error in TypeScript and Go, or throw
`IllegalStateException` in Kotlin.

Rust consumers with initialization use `output::prepared(create, evaluate)`.
The [byte limit example](../examples/traq/rust/07_custom_output.rs) parses
the configured limit during preparation and shares the resulting count between
two outputs. Each parser or processor prepares its own state.

## Read a document

Choose the input to match the work. A parser accepts Markdown and applies
its compiled grammar. A processor accepts an existing document and uses
its tree and captured syntax. Both use the same output definitions.

| Operation               | TypeScript                                | Go                                | Rust                           | Kotlin                       |
| ----------------------- | ----------------------------------------- | --------------------------------- | ------------------------------ | ---------------------------- |
| Select a parser         | `grammar.withOutput(output)`              | `grammar.WithOutput(ctx, output)` | `grammar.with_output(&output)` | `grammar.withOutput(output)` |
| Parse inline content    | `parser.parseInline(text)`                | `parser.ParseInline(ctx, text)`   | `parser.parse_inline(text)`    | `parser.parseInline(text)`   |
| Prepare a processor     | `runtime.prepare(output)`                 | `runtime.Prepare(ctx, output)`    | `runtime.prepare(output)`      | `runtime.prepare(output)`    |
| Visit nodes in preorder | `doc.walk()`                              | `doc.Nodes()`                     | `doc.nodes()`                  | `doc.walk()` yields visits   |
| Read a typed payload    | Narrow `node.kind`, then read `node.data` | `node.PayloadAs[T]()`             | `node.payload::<T>()`          | `node.payloadAs<T>()`        |
| Capture syntax          | `ast.withSyntax()`                        | `tfm.AST().WithSyntax()`          | `ast().with_syntax()`          | `ast.withSyntax()`           |
| Read syntax             | `doc.syntaxFor(node)`                     | `doc.SyntaxFor(node)`             | `doc.syntax_for(node)`         | `doc.syntaxFor(node)`        |

Spans are half-open UTF-8 byte ranges in the original Markdown. Use
`doc.source.slice(span)` in TypeScript and `doc.slice(span)` in Kotlin.
Go and Rust strings can be sliced directly at the byte boundaries supplied
by the parser.

### Payload ownership

- TypeScript exposes immutable data. A schema view shares the original nodes.
  Use `doc.matches(node, definition)` for a definition validated by that view.
- Go returns a detached `*T`. A type mismatch yields `nil, nil`. Check the
  error first, then the pointer. Use `node.DecodePayload(dst)` to supply a
  configured decoder.
- Rust borrows a typed payload from the document. A type mismatch yields
  `None`.
- Kotlin shares immutable generated payloads. Construct array fields with
  `SnapshotList.of(a, b)` or capture a list with `SnapshotList.copyOf(items)`.
  Custom payloads using `ListShape` get detached lists on each read. A type
  mismatch yields `null`, or a validation error with `requirePayload<T>()`.

### Syntax ownership

Keep a node with its document. Preorder indices are local to a snapshot.
For a node from another parse, TypeScript and Kotlin reject the lookup,
Go returns `false` as the second result and Rust returns `None`. Even an
owned node can have no syntax facts. The [syntax examples](../examples/traq/README.md)
show how to read content spans and markers from a strong emphasis node.

## Render plain text

For a single-line notification preview, use `plainText({ origin })` with the
traQ v1 grammar. It masks spoiler nodes, collapses whitespace and renders
recognized file and message links as labels. For example,
`**News**  !!secret!!` becomes `News ██████`. A code span containing
`!!secret!!` remains literal because the parser treats it as code.
Add sender names and apply delivery-specific length limits in the application.

| Option            | Default              | Effect                                                                                                                                     |
| ----------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `spoilers`        | `mask`               | Replace each rendered character in a spoiler with `█`, retaining line breaks for formatting. Use `reveal` to include the rendered content. |
| `attachmentLabel` | `[添付ファイル]`     | Text for a file embedding or a recognized file URL.                                                                                        |
| `citationLabel`   | `[引用メッセージ]`   | Text for a message embedding or a recognized message URL.                                                                                  |
| `whitespace`      | `collapse`           | Collapse whitespace runs to one space and trim the edges, or choose `preserve`.                                                            |
| `lineBreaks`      | Inherit `whitespace` | Choose `preserve` to keep rendered breaks or `collapse` to join lines with spaces.                                                         |

Preserved breaks include block separators and can include a final newline.
With `lineBreaks: 'preserve'` and `whitespace: 'collapse'`, each line is
normalized separately. Use an empty label to omit its text. Label settings
apply only to the plain-text view. You can combine that view with
`extractMessage` to get the original reference IDs and message Markdown.

The following settings keep line breaks, collapse spaces, reveal spoilers
and customize both labels for a detail view.

### TypeScript

```ts
const detail = plainText({
  lineBreaks: 'preserve',
  spoilers: 'reveal',
  attachmentLabel: '[file]',
  citationLabel: '[quote]'
})
```

### Rust

```rust
let detail = plain_text(PlainTextRendererOptions {
    line_breaks: Some(WhitespacePolicy::Preserve),
    spoilers: SpoilerPolicy::Reveal,
    attachment_label: Some("[file]".into()),
    citation_label: Some("[quote]".into()),
    ..Default::default()
});
```

### Go

```go
detail := tfm.PlainText(tfm.PlainTextRendererOptions{
    LineBreaks:      new(tfm.WhitespacePolicyPreserve),
    Spoilers:        tfm.SpoilerPolicyReveal,
    AttachmentLabel: new("[file]"),
    CitationLabel:   new("[quote]"),
})
```

### Kotlin

```kotlin
val detail = plainText(
    lineBreaks = WhitespacePolicy.PRESERVE,
    spoilers = SpoilerPolicy.REVEAL,
    attachmentLabel = "[file]",
    citationLabel = "[quote]",
)
```

## Resolve references and check mentions

For a draft such as `Hello @alice`, use the embedding plan to look up names
in your application's directory before sending the message. For incoming
messages, use the message extractor to collect the embedded IDs. The
[processing examples](../examples/traq/README.md) check whether to notify
a member of a mentioned group.

| Language   | Resolve draft names            | Restore labels                    | Match a user or their groups               |
| ---------- | ------------------------------ | --------------------------------- | ------------------------------------------ |
| TypeScript | `references.embeddingPlan`     | `references.unembeddedSource`     | `mentionsUser(refs, userId, groupIds)`     |
| Go         | `tfm.PlanReferenceEmbedding()` | `tfm.UnembedReferences()`         | `tfm.MentionsUser(refs, userID, groupIDs)` |
| Rust       | `references::embedding_plan()` | `references::unembedded_source()` | `refs.mentions_user(user_id, group_ids)`   |
| Kotlin     | `references.embeddingPlan`     | `references.unembeddedSource`     | `refs.mentionsUser(userId, groupIds)`      |

Name resolution and label restoration use outputs. Select them on a grammar
to parse Markdown or prepare them on a runtime to process an existing document.

The embedding plan resolves mentions by longest matching prefix within a
Markdown text node. It tries each spelling as a user before a group when both
are valid. User names are limited to 32 ASCII characters and group names to
30 Unicode scalar values. The resolver receives lowercase names. The embedded
label keeps the original spelling and the remaining text stays in place.

For example, `(@alice。)` prefers the group `alice。` over the user `alice`.
If only `開発` exists, `@開発部` mentions it and leaves `部` as text. The same
rule applies to `@ab` when only `a` exists and to dotted names like
`@team.dev`. Email addresses and URLs stay intact even when Markdown
formatting splits them across nodes, as in `foo+_test_@team.dev` or
`foo@team.**dev**`.

Return a UUID from the resolver to accept a candidate. An unresolved lookup
or an empty ID tries the next candidate. A malformed nonempty ID stops the
operation with an error so a shorter name cannot receive the mention.

When a run of bangs ends with a valid `!{...}` reference, the final bang
belongs to that reference. To close a spoiler immediately before literal
JSON, escape the opening brace as in `!!hidden!!\{...}`. To include a literal
pair of bangs inside the spoiler, use `!!hidden\!\!{...}!!`. Wrap a JSON
example in inline code to protect names such as `@alice` during embedding.

The mention check matches a user UUID or any of their group UUIDs. It accepts
32 hexadecimal digits or the hyphenated 8-4-4-4-12 form, with upper- or
lowercase digits. Either form can be enclosed in braces or prefixed with
`urn:uuid:`. Invalid IDs are skipped individually, so one malformed membership
still allows another group to match.

The AST and `EmbeddedInfo.id` preserve the authored spelling. The extractor
returns lowercase, hyphenated UUIDs in the user, group and channel lists.
For example, a group ID of `{01234567-89AB-CDEF-0123-456789ABCDEF}` matches a
membership supplied as `0123456789abcdef0123456789abcdef`.

Use `ReferenceKind` to distinguish user, group and channel lookups.
Each extracted `EmbeddedInfo` has an `EmbeddedKind`, which also covers files and
quoted messages. See [editing references](../packages/runtimes/traq/README.md#edit-references)
for a complete lookup and restore example.

## Handle runtime failures

Standalone `SourceText` values support UTF-8 byte offsets and edits beyond
the document byte limit. Parsing and document construction enforce that
limit on the original UTF-8 bytes.

Pass edits in source order using disjoint byte ranges in the original text.
Insertions at the same offset keep their order. For an invalid edit, inspect
the zero-based position and byte span to locate it in the submitted batch.

| Language   | Position and span of a rejected edit      |
| ---------- | ----------------------------------------- |
| TypeScript | `SourceEditError.index` and `.span`       |
| Rust       | `SourceError::edit_index()` and `.span()` |
| Go         | `Error.Path` and `.Span`                  |
| Kotlin     | `ValidationError.path` and `.span`        |

Go and Kotlin report paths such as `$.edits[1].span` for an invalid range
and `$.edits[1].text` for invalid replacement text.
For a failed slice, inspect the byte span directly. TypeScript exposes it on
`DocumentValidationError`, and Rust returns `None` from `edit_index()`.

Inspect the failure type or code before deciding whether to retry. For a
resource limit, compare the measured usage with the limit when the host
provides both. For a missing syntax error, parse again with syntax enabled.

| Language   | How to inspect a failure                                                                                                                                                                                                          |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TypeScript | Catch `MarkdownError` and inspect `code` and `operation`. For bundled Wasm, `load` identifies a fetch or file read failure and `compileRuntime` identifies a compilation failure. The original exception is available as `cause`. |
| Go         | Use `errors.As` with a `*tfm.Error`, then inspect `Code` and `Operation`. Use `errors.Is` for context cancellation and deadlines.                                                                                                 |
| Rust       | Match `Error::Parse` or `Error::MissingSyntax`. For `Error::Output`, inspect the source and downcast to `ProcessingError` for traQ processing diagnostics.                                                                        |
| Kotlin     | Inspect `MarkdownException.error.code` and `operation`. A malformed backend response raises `ProtocolException`. Direct source editing and document construction use Core's `ValidationError`.                                    |

The bundled TypeScript and Go runtimes expose the parser stage as `ParsePhase`.
It distinguishes block, inline and text rules when a diagnostic identifies a
specific rule. For an invalid grammar, use the reported configuration path
to locate the selection.

## Runtime SPI

The runtime service provider interface (SPI) is for authors who supply a
backend, connect a Wasm extension or construct documents from decoded data.
It follows the runtime contracts and may change independently of the
application and extension APIs. Keep these imports in the integration layer.
Test that layer against the matching SDK and runtime artifacts when upgrading.

- TypeScript applications can accept `Runtime` from `@traq-flavored-markdown/sdk`.
  Use `RuntimeImplementation` and `createRuntime` from `sdk/spi` for a custom
  Wasm runtime, `traq/spi` for the processing descriptor and `core/spi` for
  decoded document inputs. A custom traQ backend can bind the original source
  to decoded reference candidates with `bindReferenceEmbedding` from
  `@traq-flavored-markdown/profile-traq/spi`.
- Rust runtime authors use `markdown_grammar` for catalog construction and
  configuration types. `traq_markdown_grammar::syntax_catalog()` provides the
  bundled catalog and `Preset::TraqV1.parser()` creates a native parser. The native output API manages preparation and shared evaluation.
- Go runtime authors use `markdown.NativeOutput` and `(*markdown.Runtime).OpenExtension`
  with descriptors from `packages/sdk/go/spi`. Application code imports the
  root `tfm` package.
- Kotlin backend implementations opt in to `RuntimeImplementationApi`. Keep
  platform handles behind the SDK backend interfaces, as in the
  [in-memory backend test](../packages/sdk/kotlin/src/commonTest/kotlin/jp/traq/markdown/sdk/spi/RuntimeBindingTest.kt).

The [SDK implementation guide](../packages/sdk/docs/implementation.md) describes
the wire format, artifact identity and the responsibilities of each host.
