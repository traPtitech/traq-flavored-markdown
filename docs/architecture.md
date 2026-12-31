# Architecture and ownership

The repository is organized by responsibility first, then by language within a
package. Public packages can be installed independently, but release together at
one shared version.

| Location                                                 | Responsibility                                                                         |
| -------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `packages/core`                                          | Grammar-independent AST, declarations, parsing, rendering, extraction, and codec       |
| `packages/plugins/commonmark`                            | CommonMark contracts, syntax, and rendering                                            |
| `packages/plugins/extensions`                            | Optional math, table, mark, strikethrough, and linkify features                        |
| `packages/plugins/traq`                                  | traQ extension contracts, syntax, rendering, and extraction                            |
| `packages/profiles/commonmark`                           | CommonMark grammar and base rule order                                                 |
| `packages/profiles/standard`                             | Opt-in extension choices and their precedence relative to CommonMark                   |
| `packages/profiles/traq`                                 | traQ grammar, extraction, reference embedding, rendering and styles                    |
| `packages/core/crates/grammar`                           | Plugin selection, variants and rule ordering against a supplied catalog                |
| `packages/protocol/crates/wire`                          | Parser messages, TFMB document and TFMR reply codecs, projection modes and wire limits |
| `packages/protocol/crates/abi-{c,wasm}`                  | C buffer layout and header generation, Wasm signatures and contract generation         |
| `packages/core/crates/output`                            | Native output definitions, preparation, parsing and document evaluation                |
| `packages/protocol/crates/grammar-adapter`               | Wire grammar requests, parse modes and error translation                               |
| `packages/runtimes/standard`                             | Rust runtime for CommonMark and opt-in extensions                                      |
| `packages/runtimes/traq/crates/processing-service`       | Shared traQ grammar execution, projection consumers and bounded processing replies     |
| `packages/runtimes/traq`                                 | traQ runtime assembly, native C ABI, Wasm distribution and bundled loaders             |
| `packages/sdk/typescript/src/runtime`, `packages/sdk/go` | ABI transport, processor lifecycle, and artifact selection                             |
| `packages/core/kotlin`                                   | Generic Kotlin document model, source editing and schema validation                    |
| `packages/sdk/kotlin`                                    | Kotlin parser API, runtime SPI, immutable grammars, session management and TFMB        |
| `packages/profiles/traq/kotlin`                          | Combined traQ schema and bundled grammar values                                        |
| `packages/runtimes/traq/kotlin`                          | Kotlin processing extensions and native backend                                        |
| `packages/plugins/*/styles`                              | CSS required by each plugin's markup                                                   |
| `tools/contracts/model`                                  | Node, operation and artifact contracts, protocol identity and output plans             |
| `tools/workspace/generation`                             | Output ownership, formatting, publication and recovery                                 |
| `packages/sdk/scripts`                                   | Host contract generation                                                               |
| `packages/editor/core`                                   | Source analysis, edit plans and Markdown service contracts                             |
| `packages/editor/engine`                                 | Browser editor, Tiptap and ProseMirror integration, selection, input and previews      |
| `packages/editor/traq`                                   | traQ syntax roles, source previews and reference handling for editors                  |
| `packages/editor/vue`                                    | Vue components, editor lifecycle and suggestion menu                                   |
| `tools/contracts`                                        | Typed Rust contract exports, shared Go, TypeScript, and Kotlin generators and tests    |
| `tools/workspace`                                        | Build graph, dependency policy, checks, release, and process infrastructure            |
| `tools/corpus`                                           | Corpus collection and comparison CLI, viewer, dependencies, and tests                  |
| `examples/traq`                                          | Runnable examples of the public Rust, Go, Kotlin, and TypeScript APIs                  |
| `tests/integration`                                      | Integration suites that exercise multiple packages through their public APIs           |
| `tests/browser`                                          | Browser gallery and repository-level Playwright configuration                          |
| `tests/package-consumer`                                 | Standalone consumers tested against packed npm packages                                |
| `tests/fixtures`                                         | Shared CommonMark, source, and document contracts, plus frozen traQ expectations       |

## Dependency direction

Keep implementation code with its owner, grouped into `crates`, `typescript`,
`go`, and `kotlin` where applicable. TypeScript implementations and generated contracts
live in `typescript/src`; tests live in `typescript/tests`, beside the TypeScript
configuration files. Package tests may import their own internals. Consumers
outside the package use its exports. TypeScript tests and examples declare
development dependencies in their owning manifest, and may import shared JSON
fixtures from `tests/fixtures`. Vue component tests also share the fixtures in
`packages/editor/engine/typescript/tests/helpers`. These helpers use sibling
fixtures and public package exports. Engine-specific assertions stay in the
engine tests that exercise the implementation. Packages expose built
JavaScript and declarations through their npm exports.

```text
runtime-traq (Go, TypeScript, Kotlin) ──> SDK ──> core
runtime-traq (Go, TypeScript, Kotlin) ──> profile-traq
runtime-traq (Rust) ──> core/output, core/grammar, profile-traq, and plugin crates
runtime-standard (Rust) ──> core/output, core/grammar, profile-standard, profile-commonmark
Rust syntax profiles ──> core/grammar ──> core/parser, core/definitions
profile-traq ──> profile-standard ──> profile-commonmark
SDK binding generation ──> protocol
protocol ──> core
profile-traq (Go, TypeScript, Kotlin) ──> SDK and plugin packages ──> core
editor-core ──> core
editor-traq ──> editor-core, profile-traq and core
editor-engine (npm: editor) ──> editor-core, Tiptap and ProseMirror
editor-vue ──> editor-engine, editor-core and Vue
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

Rust defines three immutable grammar values for the traQ distribution.

- `minimal` selects `commonmark/core` under the `traq/v1` order. The core
  supplies text, blank lines, the paragraph fallback and the block policy.
- [`commonmark`](../packages/profiles/commonmark/crates/features/src/lib.rs)
  selects all CommonMark features, including HTML, under the `commonmark`
  order. This is the [standard runtime](../packages/runtimes/standard/README.md) default.
- [`v1`](../packages/profiles/traq/crates/grammar/src/presets.rs) derives
  from CommonMark, removes HTML and adds extensions and traQ plugins under
  the `traq/v1` order.

The [CommonMark profile](../packages/profiles/commonmark/crates/features/src/order.rs)
orders its own rules by phase. The [standard profile](../packages/profiles/standard/crates/features/src/lib.rs)
places [extension rules](../packages/plugins/extensions/crates/syntax/src/rules.rs)
relative to CommonMark. The traQ profile selects its plugins and inserts
its rules into the standard order, placing the spoiler rule before
strikethrough, for example. Plugins can reuse CommonMark contracts and syntax.
Linkify constructs CommonMark `Link` and `Text` nodes directly.

The [profile generator](../packages/profiles/traq/scripts/generate-bindings.ts)
publishes the same selections in TypeScript, Go and Kotlin.
Constructors merge repeated plugins, prefer an explicit variant over
an unspecified one and reject conflicting explicit variants. Each host sends
[a configuration](../packages/sdk/docs/implementation.md#grammar-configuration)
with the order name and one entry per plugin, sorted by plugin name.
The runtime resolves names against its catalog and includes the plugins'
required providers before filtering each phase's rule list. For example,
`commonmark/link` and `commonmark/image` share one `commonmark/references`
provider for reference definitions and closing brackets. Catalog-local numeric
IDs link metadata records. Applications can prepare a grammar before loading a runtime.

Rust applications use `runtime.compile(&v1())` and select typed outputs with
`grammar.with_output(...)`. A tuple combines several outputs in one parse.
`runtime.prepare(output)` evaluates the same definition on existing documents.
Both paths use the same evaluation code and allocate fresh result slots per call.
Applications can derive a grammar with `with` and `without`. The native
`GrammarBuilder` also supports application-defined plugins and rule precedence.

## Runtime boundaries

The Rust runtime has two host boundaries. Both use `traq-markdown-processing-service` to
compile grammar configurations, encode documents and syntax facts, decode
and validate existing documents, prepare and execute ordered projection jobs,
and write bounded binary or JSON replies. The processing service delegates grammar requests to
`markdown-grammar-adapter` and uses `markdown-runtime-wire` for shared codecs.

- `traq-markdown-wasm` owns the instance's configured grammar, input and output
  buffers, and cached consumers. Hosts copy the response before the next call.
  Shared Rust signatures generate the parser's entry points and SDK contract.
  The traQ processing extension declares its signatures alongside the runtime.
- `traq-markdown-c-api` exposes the [native C ABI](../packages/runtimes/traq/include/traq_markdown.h).
  A grammar handle parses documents with optional syntax. A prepared parser
  retains the grammar and its native jobs across calls. A processor runs those
  jobs on a serialized document. Calls borrow host input and return
  independently owned buffers.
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
When validating a document against another schema, Core checks placement
and child rules again. Nodes with the same payload shape instance reuse
their validated byte count when checking the document payload limit.

The [traQ profile](../packages/profiles/traq/README.md) combines these
schemas and exports `minimal`, `commonmark`, `v1` and `grammarOf` using the SDK's `Grammar` type.
The `Plugin` value lives in Core so plugin modules can declare typed syntax
selections independently of the SDK. The profile supplies the matching schema to the native binding.

The [Kotlin SDK](../packages/sdk/README.md#kotlin-multiplatform) depends on
Core. Applications use `Grammar`, `Output<T>` and `Parser<T>` from
`jp.traq.markdown.sdk`. Runtime authors opt in to `RuntimeImplementationApi`
in `jp.traq.markdown.sdk.spi`. A `RuntimeBinding` checks the ordered payload
layout against the schema and owns the document codec and grammar catalog.
Each call to `openRuntime()` creates an independent session that owns its
grammars and document processors. Each compiled grammar owns its parsers.

[Runtime-traq](../packages/runtimes/traq/kotlin/README.md) combines the SDK,
profile and native backend. It checks the C ABI ID, wire contract ID and
document limits. It passes the native contract's `sourceText` mapping to
the SDK's document codec. The public `capabilities` property exposes the
grammar catalog and limits.

`withRuntime` scopes the runtime with Kotlin's `use`. A call to
`grammar.withOutput(output)` prepares the native jobs and orders the Kotlin
transforms. Each call to `parse` or `parseInline` uses one Rust document for
all jobs. The runtime transfers the tree to Kotlin when an output requests
`ast` or `ast.withSyntax()`. A processor prepared by `runtime.prepare(output)`
uses the same decoders and transformations with the supplied tree. Android
and JVM share a JNI bridge. iOS uses
Kotlin/Native cinterop. Both paths copy replies and free native buffers.

The SDK serializes parsing and response validation per grammar. A malformed
preparation or parse reply raises `ProtocolException` and closes the grammar and its parsers.
Structured engine failures propagate as `MarkdownException`. Kotlin `map`
and `combine` callbacks run after the SDK releases the grammar lock.

Documents cross this boundary as [TFMB](../packages/runtimes/traq/binary.md).
The reader checks parent and subtree ranges and feeds nodes directly into
`schema.buildDocument`. Syntax facts follow the same preorder. The writer
walks the tree to send existing documents to extractors and renderers.
The SDK encodes jobs in evaluation order and the traQ runtime decodes each
result according to its requested kind. For [TFMR replies](../packages/runtimes/traq/binary.md#composite-reply)
the SDK checks the requested sections and result count. The document and
syntax share a preorder index. Each native job receives one result in order.

Workspace descriptors declare owners and permitted dependency directions.
The checks read npm, Cargo and Go graphs and inspect Gradle's production
source sets. Cross-language ownership rules are independent of package order
and npm peer dependencies. Within each package, the workspace check also
traces relative imports and re-exports between TypeScript modules and Vue
scripts, including type-only references. A cycle reports the path back to
the first repeated module.

Plugin catalogs define public keys, declarations and payload membership.
Syntax plugins own rule IDs and variants. The [traQ grammar](../packages/profiles/traq/crates/grammar/src/catalog.rs)
combines them in precedence order. The [plain-text preset](../packages/profiles/traq/crates/processing/src/presets/traq/plain_text.rs)
assembles rendering plugins independently. Workspace checks enforce the
dependency boundaries for each crate and its package owner.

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

The [traQ profile](../packages/profiles/traq/crates/processing/src/embedding.rs)
owns reference lookup order, source edits and label restoration. A Rust plan
keeps a source snapshot and one UTF-8 byte range per target. It expands
prefixes from longest to shortest as the resolver needs them, even after
the document has been dropped. The [wire projection](../packages/runtimes/traq/crates/processing-service/src/embedding.rs)
sends the original label once per target. Consecutive prefixes with the same
lookup kinds share a [single entry](../packages/runtimes/traq/binary.md#reference-embedding)
when both the source and normalized name shrink by one ASCII byte per step.
TypeScript, Go and Kotlin validate every entry before calling a resolver.
They expand lookups on demand and stop at the first match for each target.
Callers can request the complete candidate list separately.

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

TypeScript and Kotlin check field names and local placement constraints
when constructing definitions. References to other node kinds are resolved
against the active schema so plugins can declare their contracts independently.
Custom validators must give stable results for the same input. TypeScript
calls a node validator with the captured definition as its receiver.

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
coverage. `SourceView::source_fragments` uses shared linear/replacement segments to
exclude source removed by joins and retain the origins of normalized characters
and partially consumed tabs. It supplies rule-facing provenance without adding
editing metadata to AST nodes or changing the host wire contract.
Optional `parse_with_syntax` calls produce a parallel source-fact tree while the
grammar recognizes content and markers. Wasm transfers those facts as a flat
preorder table alongside the AST. The TypeScript boundary validates every record
and source span, then binds immutable facts to the owned document's nodes.

The editor core converts UTF-8 spans to UTF-16 ranges and derives line context
from the syntax roles supplied by the host. The `editor-traq` adapter provides
roles and source descriptions for traQ. Its `createMarkdownServices` function
connects the host's parser and renderer to the editor core's `MarkdownServices`
interface.

The browser engine uses these services for editing and previews. It owns selection, composition, history and the mounted DOM.
Each snapshot maps between UTF-16 positions in the stored source and the
projected text, where references occupy one code unit. Each document opening
starts a fresh history and cancels old work, including when the key is reused.

Vue components can create an editor from configuration or mount an existing
editor. Applications own the lifetime of editors they pass to Vue.

Go `ast.Document` is a value handle. Its nodes, iterators and retained TFMB
frame share a private snapshot. Binding captures the frame before calling
the host factory, so reassigning the input preserves the in-flight tree.
Payload decoding returns detached values.
Rust's `DocumentBuilder` consumes `NodeInput` roots and validates them before
returning a `Document`. Consumers borrow that document and reuse its validation facts.

CommonMark parsing owns URL encoding, code language interpretation, and syntax recognition. Display profiles
own URL acceptance, image domains, raw HTML, spacing, and presentation adapters.
The traQ `spacing` feature retains additional source blank lines; empty quote
visibility belongs to presentation. It is not a legacy API compatibility layer.

TypeScript and Go compile each grammar in its own Wasm instance. Parser jobs
share one tree and return a document when an output needs it.
The traQ processing service validates and normalizes all projection jobs before
opening consumers. Identical jobs share a consumer and retain one result
slot per request. The [projection declarations](../packages/runtimes/traq/crates/processing-service/src/abi.rs)
bind each request tag and option type to a Rust result type. The same
declarations generate the response enum and register the schemas for both
entry points. A processor
evaluates an existing document directly on the host or sends one TFMB frame
to a dedicated Wasm instance for all native jobs. The SDK validates the response envelope,
frame and projection count before passing owned results to extension decoders
and host transforms. Go releases the session lock before these callbacks. Reusing an
output inside a combined plan evaluates it once per parse or process call.

The traQ profile's renderer assembles the HTML handlers. Its `adapters` entry point supplies highlighting and math through
optional plugin integrations.

The contract ID covers wire semantics, including constraints, defaults for
omitted fields, ordered ABI parameters, limits and the grammar catalog's
supported order and variant names. The catalog assigns indices after validation in public export order.
Wasm assembly compares the embedded catalog with the exported Rust value.
Documentation and generated type display names do not affect the ID.
The Wasm build script follows local Cargo dependencies, including optional
and build dependencies, and skips development dependencies. It fingerprints
each package's manifest, source tree and build script together with the
workspace manifest, lockfile and Rust toolchain. This gives the contract
exporter and the Wasm build a shared source identifier across feature sets.
The artifact digest identifies the exact bytes. Runtime limits and linker memory use shared native definitions.
Host limits and wire error decoders are generated from those contracts.

## Placement rules

The SDK owns the shared parser contract and exports its schemas for host binding
generation. The traQ runtime assembles that contract with its concrete grammar
catalog, node contracts, and processing extension.
The `traq-markdown-nodes` crate selects the catalogs used by the runtime codec
and the wire build script. The build script and Wasm exporter use its `contracts`
feature to resolve the same layouts through the library in `tools/contracts/rust`.
Standalone core and plugin export commands live in `tools/contracts/cli`.

The Rust exporter preserves field requirements, defaults and nullable types.
[`tools/contracts/model`](../tools/contracts/model/schema.ts) resolves references
and checks defaults against the resulting shapes before emitting bindings.
Each resolved field carries its expanded shape and one presence rule
(required, optional or defaulted). Emitters retain the declared shape for
naming references and use the resolved field for omission and validation.
Emitters use the declared name for public types. `resolveType` follows aliases to
inspect a constraint or choose a host representation while preserving nested
references. `expanded` resolves the entire shape for wire layout and validation.
For optional fields, omission selects the declared default. For required fields,
a schema default is descriptive metadata. An explicit `null`
is a value and requires a nullable shape. The language emitters choose the host
representation for these cases. When adding a field constraint, cover its
default in `tools/contracts/tests/ir.spec.ts` and its wire behavior in the
corresponding generator tests.

The [node module](../tools/contracts/model/nodes.ts) binds each wire kind to
its public type name and the concrete payload declaration behind any aliases.
It checks that each payload has one node kind and resolves the required
array used for child arity. Emitters apply their language's naming rules to
these bindings.

The [TypeScript planner](../tools/contracts/emitters/typescript/plan.ts) derives
type expressions and runtime checks from declarations. It reads enum values
and array bounds for the editor from expanded shapes, including nullable aliases.
Validators follow dependency order and public types follow declaration order.

The [Go planner](../tools/contracts/emitters/go/plan.ts) chooses declaration
names, field storage and JSON tags before rendering. Struct declarations and
decoders share one field plan. Node methods belong to the concrete receiver
even when a public payload type is an alias. Named lists own their decoders.
Nullable field aliases use pointers and delegate validation to the enclosing
decoder. Top-level contracts require a type that can own a decoder method.

The [Kotlin planner](../tools/contracts/emitters/kotlin/plan.ts) builds declarations
in dependency order and emits them in contract order. Defaults, property checks,
and payload accessors share the same Kotlin types. Public signatures retain
aliases, while nested union variants use their declaring class. Records
check bounds inherited through aliases, including nullable list elements.
Standalone constrained scalars and collections use serializable Kotlin value
classes so decoding a root enforces its bounds without changing its wire shape.

Kotlin generates [SnapshotList](../packages/core/kotlin/src/commonMain/kotlin/jp/traq/markdown/core/SnapshotList.kt)
for each array, including nested arrays. It owns the list structure. The
generated element types provide deep immutability. JSON encodes the same arrays
and TFMB builds each list directly from its frame. Documents can share generated
payloads after validating their contents and charging the payload budget.
Custom schemas use `ListShape` for mutable lists. `SnapshotListShape` requires
elements that can be shared.

`tools/workspace/generate.ts` assembles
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
