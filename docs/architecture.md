# Architecture and ownership

The repository is organized by responsibility first, then by language within a
package. Public packages can be installed independently, but release together at
one shared version.

| Location                                                 | Responsibility                                                                      |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `packages/core`                                          | Grammar-independent AST, declarations, parsing, rendering, extraction, and codec    |
| `packages/plugins/commonmark`                            | CommonMark contracts, syntax, and rendering                                         |
| `packages/plugins/extensions`                            | Optional math, table, mark, strikethrough, and linkify features                     |
| `packages/plugins/traq`                                  | traQ extension contracts, syntax, rendering, and extraction                         |
| `packages/profiles/commonmark`                           | CommonMark grammar and build-time rule ordering for derived profiles                |
| `packages/profiles/traq`                                 | traQ grammar, extraction, reference embedding, rendering, styles and editing policy |
| `packages/protocol/crates/grammar`                       | Grammar configuration against a supplied syntax registry                            |
| `packages/protocol/crates/wire`                          | Shared parser messages and wire limit types                                         |
| `packages/protocol/crates/abi-{c,wasm}`                  | C buffer layout and header generation, Wasm signatures and contract generation      |
| `packages/protocol/crates/runtime`                       | Host-independent grammar compilation, parse modes and error translation             |
| `packages/runtimes/standard`                             | Rust runtime for CommonMark and opt-in extensions                                   |
| `packages/runtimes/traq`                                 | traQ runtime assembly, native C ABI, Wasm distribution and bundled loaders          |
| `packages/sdk/typescript/src/runtime`, `packages/sdk/go` | ABI transport, processor lifecycle, and artifact selection                          |
| `packages/core/kotlin`                                   | Generic Kotlin document model, source editing and schema validation                 |
| `packages/sdk/kotlin`                                    | Kotlin parser API, runtime SPI, immutable grammars, session management and TFMB     |
| `packages/profiles/traq/kotlin`                          | Combined traQ schema and v1 grammar                                                 |
| `packages/runtimes/traq/kotlin`                          | Kotlin processing extensions and native backend                                     |
| `packages/sdk/typescript/src/editor`                     | Source analysis and edit plans using application-supplied syntax roles              |
| `packages/plugins/*/styles`                              | CSS required by each plugin's markup                                                |
| `packages/sdk/scripts`                                   | Host contract generation                                                            |
| `packages/vue-editor`                                    | Vue reference input, ProseMirror integration, composition and selection handling    |
| `tools/contracts`                                        | Typed Rust contract exports, shared Go, TypeScript, and Kotlin generators and tests |
| `tools/workspace`                                        | Build graph, dependency policy, checks, release, and process infrastructure         |
| `scripts`                                                | Thin developer command entrypoints                                                  |
| `tools/corpus`                                           | Corpus collection and comparison CLI, viewer, dependencies, and tests               |
| `examples/traq`                                          | Runnable examples of the public Rust, Go, Kotlin, and TypeScript APIs               |
| `tests/integration`                                      | Integration suites that exercise multiple packages through their public APIs        |
| `tests/browser`                                          | Browser gallery and repository-level Playwright configuration                       |
| `tests/package-consumer`                                 | Standalone consumers tested against packed npm packages                             |
| `tests/fixtures`                                         | Shared CommonMark, source, and document contracts, plus frozen traQ expectations    |

## Dependency direction

Keep implementation code with its owner, grouped into `crates`, `typescript`,
`go`, and `kotlin` where applicable. TypeScript implementations and generated contracts
live in `typescript/src`; tests live in `typescript/tests`, beside the TypeScript
configuration files. Package tests may import their own internals. Consumers
outside the package use its exports. TypeScript tests and examples declare
development dependencies in their owning manifest, and may import shared JSON
fixtures from `tests/fixtures`. Packages expose built JavaScript and
declarations through their npm exports.

```text
runtime-traq (Go, TypeScript, Kotlin) ──> SDK ──> core
runtime-traq (Go, TypeScript, Kotlin) ──> profile-traq
runtime-traq (Rust) ──> protocol, profile-traq, and plugin crates
runtime-standard (Rust) ──> protocol, profile-commonmark, plugin-extensions
profile-traq ──> profile-commonmark
SDK binding generation ──> protocol
protocol ──> core
profile-traq (Go, TypeScript, Kotlin) ──> SDK and plugin packages ──> core
vue-editor ──> SDK
plugin-extensions, plugin-traq ──> plugin-commonmark
plugin syntax crates ──> shared syntax conventions and core
```

The runtime distribution composes the Rust plugins and publishes the grammar
catalog in its Wasm and native metadata. The Wasm SDK checks the shared parser
protocol and negotiates traQ processing independently. The bundled runtimes use
the traQ profile's TypeScript and Kotlin schemas and Go payload factory.
Applications loading their own Wasm with the SDK supply matching host node
definitions or a payload factory. The module's `sourceText` metadata identifies
the node kind and field that can borrow original source text in TFMB frames.

## Grammar selection and rule order

The [Standard Runtime](../packages/runtimes/standard/README.md) defaults to the
[CommonMark selection](../packages/profiles/commonmark/recipes/commonmark.json).
Extensions and traQ plugins can reuse CommonMark contracts and syntax.
For example, linkify constructs CommonMark `Link` and `Text` nodes directly.

The [traQ v1 selection](../packages/profiles/traq/recipes/v1.json) removes HTML
and adds plugins to CommonMark. The binding generator expands this recipe for
all four languages. Cargo builds each phase's order from the
[CommonMark rules](../packages/profiles/commonmark/recipes/order.json),
[standard extensions](../packages/profiles/commonmark/recipes/order-extensions.json)
and [traQ rules](../packages/profiles/traq/recipes/order-v1.json).
For example, v1 selects the `bang` variant of `traq/spoiler` and places its
inline rule before strikethrough.

The TypeScript, Go and Kotlin SDKs expose immutable grammar values.
Constructors merge repeated plugins, prefer an explicit variant over
an unspecified one and reject conflicting explicit variants. Each host sends
[a configuration](../packages/sdk/docs/implementation.md#grammar-configuration)
with the order name and one entry per plugin, sorted by plugin name.
The runtime resolves names against its catalog and filters each phase's
rule list to the selected plugins. Catalog-local numeric IDs link metadata
records. Applications can prepare a grammar before loading a runtime.

Rust applications can start with the same selection through `v1::parser()`
or customize it through `v1::builder()`. The native `GrammarBuilder` also
supports application-defined plugins and rule precedence.

## Runtime boundaries

The Rust runtime has two host boundaries. Both use `traq-markdown-wire` to
compile grammar configurations, encode documents and syntax facts, decode
and validate existing documents, configure extractors and renderers, process
ordered projection jobs, and write bounded binary or JSON replies. The wire
crate depends on the grammar and processing crates and has no host-specific state.

- `traq-markdown-wasm` owns the instance's configured grammar, input and output
  buffers, and cached consumers. Hosts copy the response before the next call.
  Shared Rust signatures generate the parser's entry points and SDK contract.
  The traQ processing extension declares its signatures alongside the runtime.
- `traq-markdown-c-api` exposes the [native C ABI](../packages/runtimes/traq/include/traq_markdown.h).
  Each opaque parser handle owns an immutable grammar. Projection jobs use
  call-local consumers. Standalone extraction and plain-text rendering use
  independent, reusable handles and accept a serialized document without
  a live parser. Calls borrow host input and return independently owned buffers.
  The generated C header and library expose the same C ABI ID for callers to
  compare before passing handles or buffers. The native runtime reports its
  wire contract ID, payload layout and shared resource limits.

The Wasm runtime declares its wire and linear-memory limits in artifact
metadata. The Wasm build applies the same memory limit to the module. Host SDKs
verify the parser protocol and extension IDs and bound requests and replies by
both the runtime's advertised limits and their own limits.

The [Kotlin Multiplatform build](../settings.gradle.kts) separates document
construction from native processing. [Core](../packages/core/README.md#kotlin-multiplatform)
depends only on the Kotlin standard library. It defines the document tree,
source operations and the schema API for registering typed payloads.
`schema.buildDocument` validates spans,
payloads, child policies and limits. A document owns an immutable tree and
an index for navigation. Keeping a node retains its subtree without keeping
the source or the rest of the document. Syntax lookups use
`Document.indexOf` to check membership and address the preorder records
directly.

Each `plugin-*` module depends on Core and supplies its own generated payload
types, typed `node` builders, field declarations, child policies and syntax
constants. Core uses the field declarations to validate Unicode, enforce
the document payload limit and copy handwritten records and nested lists.
The [traQ profile](../packages/profiles/traq/README.md) combines these
schemas and exports `v1` and `grammarOf` using the SDK's `Grammar` type.
The `Plugin` value lives in Core so plugin modules can declare typed syntax
selections independently of the SDK. Applications can build and edit traQ
documents without a native backend.

The [Kotlin SDK](../packages/sdk/README.md#kotlin-multiplatform) depends on
Core. It exposes the parser and grammar values in `jp.traq.markdown.sdk`
and the backend interfaces in `jp.traq.markdown.sdk.spi`. Runtime authors
opt in to `RuntimeImplementationApi` to implement backends and run their own
operations through `RuntimeBinding.call`. Parser clients use the runtime's DSL.
Each `RuntimeBinding<R, B>` lends a `Parser<R>`. Its `call` callback receives
the concrete backend type `B` after an identity check against the binding
that opened the parser. The session pairs that binding with a handle of the
same backend type.
The runtime supplies the marker type `R`, so only `Parser<Traq>` accepts traQ
processing extensions.
The SDK handles protocol messages, TFMB frames and session lifetime. It derives
TFMB readers and writers from explicit schema field names and checks them against
the runtime's advertised layout before opening a session. Each binding
owns a `DocumentCodec` for frame I/O and an optional immutable grammar
catalog. The runtime calls `binding.encodeGrammar(grammar)` to serialize
the selected plugins and check the request size before opening the parser.
Malformed frames and replies raise `ProtocolException`. Structured backend
errors propagate as `MarkdownException`.

[Runtime-traq](../packages/runtimes/traq/kotlin/README.md) combines the SDK
and profile. It supplies the native backend and processing extensions.
It checks the C ABI ID, wire contract ID and document limits. It passes
the native contract's `sourceText` mapping to the SDK's document codec.
The `parse` and `parseInline` builders register jobs in selection order.
Each projection defines its wire kind, options and result decoder.
The runtime returns a `ParseResult` whose `require…()` methods read selected
outputs and report missing selections. Rust parses a document
once per request and shares it across jobs. Only `ast()` requests the
additional transfer and reconstruction of the document in Kotlin.
The public `capabilities` property exposes the grammar catalog and limits.

Each `withParser`, `withMessageExtractor` or `withPlainTextRenderer` block borrows
one session. The SDK serializes calls and closes the backend on every exit
using Kotlin's `use`. The inline entry points borrow a value from a
`BackendSession`. Non-inline factories select the grammar, encode configuration
and open native handles. Android and JVM use a shared JNI bridge and iOS uses
Kotlin/Native cinterop. Both paths copy each reply and free the native buffer
before returning. Decoding runs after the SDK releases the lock.

Documents cross this boundary as [TFMB](../packages/runtimes/traq/binary.md).
The reader checks parent and subtree ranges and feeds nodes directly into
`schema.buildDocument`. Syntax facts follow the same preorder. The writer
walks the tree to send existing documents to extractors and renderers.
Parsing returns a document by default. When a block selects outputs, the
traQ runtime batches the jobs in one call and requests a document only for
`ast()`. It owns the request format, the order of the results and their
JSON decoding. For [TFMR replies](../packages/runtimes/traq/binary.md#composite-reply)
the SDK checks the requested sections and result count. The document and
syntax share a preorder index. Each native job receives one result in order.

Workspace descriptors declare owners and permitted dependency directions.
Actual npm, Cargo, and Go graphs are read separately. Package ordering and npm
peer dependencies do not implicitly define cross-language ownership rules.

Plugin-owned feature catalogs are the single source of payload membership and
contract metadata. The traQ profile selects public exports, factories and
rule precedence. `GrammarProfile` and `TextProfile` expose only their applicable
capabilities. Selected text features always carry a text factory. Text factories
and block sequence policies remain separate providers with independent uniqueness
checks. Every production crate has an explicit capability policy in addition to
its package owner policy.

## Boundary vocabulary

| Term                                     | Meaning                                                                                                        |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Payload (`Text`, `Stamp`, `Table`, etc.) | A node's semantic data, separate from its source span and children; public payload names have no `Data` suffix |
| Node definition                          | A node identity, payload validator, role, and child-structure contract                                         |
| Plugin declaration                       | Names and identities without an execution implementation                                                       |
| Syntax / render plugin                   | Rules or handlers implementing selected declarations                                                           |
| Registration handle                      | A builder entry that survives replacement of the registered value                                              |
| `Document`                               | Validated immutable snapshots returned by parsers, decoders and builders                                       |
| `DocumentSchema`                         | Node contracts for TypeScript and Kotlin, independent of display handlers                                      |
| `NodeVariant`                            | The discriminated union of node kind and semantic payload                                                      |
| Render session                           | Reusable context and rendering configuration                                                                   |
| Render plan                              | Node selections, omissions, plain-text child replacements, and separators                                      |
| Source-preserving message text           | Markdown source with semantic references restored to labels                                                    |
| Display plain text                       | Text produced by interpreting document structure                                                               |
| Reference embedding                      | Lookup candidates and edits that insert reference notation into source                                         |
| Resource card                            | File, message, or URL metadata used alongside rendered HTML                                                    |
| `TraqUrlClassifier`                      | Lexical classification of absolute traQ resource URLs; an empty origin disables it                             |

Source span operations preserve UTF-8 byte boundaries and original BOM, CRLF,
and NUL characters. Parsers, decoders and builders produce immutable documents.
Renderers and extractors share the same validated tree. To change the Markdown,
apply source edits and parse the result to recompute spans and syntax facts.
TypeScript schemas reject unknown nodes by default; `withUnknownNodes()` opts into
preserving opaque application nodes while continuing to check known payloads.
Custom inline or block nodes declare their role in a schema to participate in
known parent structures. Render handlers are selected separately. Each Wasm
runtime registers the wire contracts for its nodes. The SDK validates parsed
documents with the schema supplied by the application.

Native node roles come from their static structure contract. Validation always
checks that structure before payload-specific validation. A small payload derive
shares field constraints with JSON Schema and generates accounting boilerplate.
Core describes child roles, kinds, and sequences; table-specific payload fields
and row arity are supplied by the extensions contract. TypeScript, Go, and
Kotlin validators consume the same exported structure.

TypeScript exposes read-only `Document` and `Node` types. The document
owns a validated snapshot. Render handlers, traversal, and plans
retain readonly payload and ancestor types. Native parser APIs distinguish
`SourceOffset` from `ViewOffset` through matching, slicing, and source joins;
conversion to original byte spans occurs through the source map.
The boundary map used for AST envelopes remains distinct from exact source
coverage. `SourceView::source_spans` uses shared linear/replacement segments to
exclude source removed by joins and retain the origins of normalized characters
and partially consumed tabs. It supplies rule-facing provenance without adding
editing metadata to AST nodes or changing the host wire contract.
Optional `parse_with_syntax` calls produce a parallel source-fact tree while the
grammar recognizes content and markers. Wasm transfers those facts as a flat
preorder table alongside the AST. The TypeScript boundary validates every record
and source span, then binds immutable facts to the owned document's nodes.
The `sdk/editor` adapter converts coordinates and derives line context from those
facts and application-supplied syntax roles. The traQ profile provides roles and
source descriptions for its plugins. The Vue editor consumes the host's source
analysis and HTML rendering callbacks.

Go `Document` exposes read-only source, node, span, and child accessors. Payload
decoding returns detached values. `BuildDocument` validates `NodeInput` subtrees
and stores their payloads in the same preorder representation as the decoder.
Rust's `DocumentBuilder` consumes `NodeInput` roots and validates them before
returning a `Document`. Consumers borrow that document and reuse its validation facts.

CommonMark parsing owns URL encoding, code language interpretation, and syntax recognition. Display profiles
own URL acceptance, image domains, raw HTML, spacing, and presentation adapters.
The traQ `spacing` feature retains additional source blank lines; empty quote
visibility belongs to presentation. It is not a legacy API compatibility layer.

TypeScript parsers return a document immediately. With `process`, the output map selects native jobs and host callbacks. The traQ runtime parses once in the parser's
Wasm session and runs the requested native consumers over that validated tree.
The codec writes the AST into the response when a host consumer needs it or the
caller requests it as an output. The traQ profile's renderer assembles the HTML
handlers. Its `adapters` entry point supplies highlighting and math through
optional plugin integrations.

The contract ID covers wire semantics, including constraints, defaults, ordered
ABI parameters, limits and the grammar catalog's supported order and variant
names. Documentation and generated type display names do not affect it.
The Wasm source fingerprint covers implementation inputs, including the
plugin selections and rule-order files. The artifact digest identifies the
exact bytes. Runtime limits and linker memory use shared native definitions.
Host limits and wire error decoders are generated from those contracts.

## Placement rules

The SDK owns the shared parser contract and exports its schemas for host binding
generation. The traQ runtime assembles that contract with its concrete grammar
catalog, node contracts, and processing extension.
Shared generators belong in `tools/contracts/model`, `emitters`, and `io`; their
tests live in `tools/contracts/tests`. `tools/workspace/generate.ts` assembles
owner-specific targets. Contract generation, TypeScript, styles, Wasm, and artifact
metadata are separate build tasks, and selected builds visit only their required
owners. Root entry points coordinate package-level tools.

Corpus commands create a comparison run with immutable outputs, input/artifact
digests, revision and environment metadata, and a completion manifest. A shared
protocol defines TypeScript and Go outcomes; each side is either a typed success
or a typed error. Baseline caches are separate from run outputs. The viewer query
controller owns category, review, filter, search, mode, and normalized page transitions; components
render those values without retaining a competing page state.
Report generation classifies saved outcomes using versioned mechanical rules;
the compact classification index records multiple labels and full/partial
coverage separately from exclusion combinations. Viewer queries use that index
for category counts and review queues without decoding all output chunks.

Package README files describe public APIs and local responsibilities. This
document is the source of truth for cross-package ownership.
