# SDK implementation notes

This guide describes the native/host boundary. The [SDK README](../README.md)
owns public usage examples.

## Ownership and generated contracts

Rust owns grammar composition, parsing, typed payloads, and semantic validation.
[The feature table](../../profiles/traq/crates/features/src/registry.rs) joins
node contracts and implementation factories. CommonMark syntax plugins such as
`commonmark/heading` share the core node contracts and register separately in
the [syntax catalog](../../profiles/traq/crates/features/src/profiles.rs). The traQ profile
defines its syntax and plain-text selections independently. Optional Cargo
features keep the parser and renderer dependencies separate. The profile also
owns the frozen TLD policy passed to the configurable link recognizer.
[The node codec](../../runtimes/traq/crates/nodes/src/lib.rs) registers the
selected node contracts.

### Grammar configuration

Rust defines the [CommonMark selection](../../profiles/commonmark/crates/features/src/lib.rs)
and [rule order](../../profiles/commonmark/crates/features/src/order.rs).
The [standard profile](../../profiles/standard/crates/features/src/lib.rs) inserts extension rules into that order.
The [traQ profile](../../profiles/traq/crates/features/src/profiles.rs) extends
the standard order with traQ rules. Both `minimal` (core only) and `v1`
use this `traq/v1` order. The full `commonmark` selection uses the
`commonmark` order.

The [Rust exporter](../../profiles/traq/crates/features/src/bin/export-traq-recipes.rs)
resolves all three selections against the profile’s syntax catalog.
The [profile generator](../../profiles/traq/scripts/generate-bindings.ts)
turns those configurations into immutable grammar values for TypeScript, Go
and Kotlin.

The SDKs merge repeated selections by plugin name. Explicit variants take
precedence over unspecified ones, and conflicting explicit variants fail
construction. The host sends the resulting selection sorted by plugin name.
For example, a grammar with CommonMark core and the `bang` spoiler variant
produces this configuration.

```json
{
  "order": "traq/v1",
  "plugins": [
    { "plugin": "commonmark/core" },
    { "plugin": "traq/spoiler", "variant": "bang" }
  ]
}
```

The [grammar compiler in Rust](../../core/crates/grammar/src/configuration.rs)
resolves the order and each selection in the runtime's catalog. It rejects unknown
names, unsupported variants and duplicate plugin entries in the request.
The compiler adds required providers, filters each phase's ordered rules to
the resulting plugins and checks that the order covers their rules. For example,
a host selects `commonmark/link` or `commonmark/image` and the compiler adds
`commonmark/references` once. Numeric IDs identify records within a catalog.
The configuration uses stable names throughout.

### Projection bindings

The [wire crate](../../protocol/crates/wire/src/projection.rs) owns the
document modes used in parser requests. The SDK generator reads their
serialized names from the Rust export and emits TypeScript, Go and Kotlin
bindings. The [projection generator](../scripts/codegen/projection.ts)
also supplies the operation signatures used by the TypeScript and Go hosts.

### Document contracts

A document is `{ source, children }`; a node is
`{ kind, span, data, children }`. Spans address UTF-8 bytes in the original
source. Node identities are independent of Rust type names and package paths.
CommonMark, optional extensions, and traQ contracts have separate owners.
Generated TypeScript `NodeDefinition` values combine kind, payload validator, role,
allowed children and required direct parents. The profile publishes their wire
union. The TypeScript host assembles its
`DocumentSchema` from the selected definitions and the Go host supplies the
selected payload factories.

The normalized contract model preserves request/response direction, defaults,
named references, and tagged unions. Request schemas use Rust deserialization
contracts; response schemas use serialization contracts. Unsupported constraints
and generated-name collisions fail generation. Output manifests define the
managed source files, so generation and stale-output checks use the same plan.

TypeScript codecs use `createDocument({ input, schema, limits })` from the core
SPI to validate spans, payloads and tree structure and own an immutable snapshot.
Parsing and processing return a typed view. Calling `schema.validate(document)`
checks that snapshot against another set of definitions and preserves node
identity and syntax records. Each view retains its own validation result.
Custom node declarations supply roles for parent constraints. A node with
required parents must have a known direct parent of an allowed kind, even in an
open schema. Rust borrows a `Document` as `&Document`. Go retains a read-only
tree and checked wire snapshot. The Wasm wire codec
accepts the SDK's closed set of built-in contracts.

## Artifact identity and transport

[The parser contract exporter](../../protocol/crates/abi-wasm/src/contracts.rs) defines the
shared operations, argument shapes, required exports, and schemas for host bindings.

The [projection roles](../../protocol/crates/abi-wasm/src/contracts/projection.rs)
define the input encoding, Wasm parameters and result for each prepared parser
and processor operation. The Rust exporter checks the signatures of the
concrete functions when binding these roles. The SDK generator reads the
roles and document mode names from `projection.json`. Wasm assembly checks
the runtime's declared processing operations against the SDK roles.

TypeScript and Go check extension descriptors against those roles when
preparing outputs. The native Kotlin backend manages its own handles and
uses the shared document modes when serializing projection requests.

The traQ Wasm exporter uses that contract alongside the concrete node contracts.
grammar catalog, and traQ processing schemas. During assembly it verifies that
its parser contract matches the SDK contract. The TypeScript transport and core
Go binding use the generated descriptors. Each reply contains either `ok` or
`error`. Errors carry a code and message. The generated contract also supports
`path`, `nodePath`, `offset`, `span`, `phase`, `rule` and `payloadType`.
`nodePath` is a sequence of zero-based child indices, independent of payload
fields. The public operation identifies the caller's entry point, with the
underlying runtime operation preserved in the cause when it differs.

Every `resource_limit` reports a nonempty `resource` and a numeric `limit`.
A measured `actual` is optional because a reader can stop before scanning an
entire input. A limit of zero is meaningful. The traQ processing extension
includes its origin byte and projection job limits in its contract identity.

Grammar selection failures use `invalid_grammar`, malformed request data uses
`invalid_request`, and rule violations use `invalid_rule_output`. An invalid
source edit uses `invalid_edit`. Errors from host output mappings propagate
directly to the caller.

The [SDK binding generator](../scripts/codegen/abi.ts) defines the host ceilings
and emits them for both TypeScript and Go. Each binding applies those ceilings
alongside the limits advertised by the Wasm artifact.

The [frame declarations](../../protocol/crates/frame/src/lib.rs) define the
ordered fields and marker tags for TFMB documents and TFMR replies.
Rust derives typed field accessors from these declarations. The core, parser and
artifact exporters include the same `documentFormat` for host code generation
and contract identity.

The [shared document codec](../../protocol/crates/wire/src/document.rs) checks
record offsets, flags, tree shape and byte limits. The [traQ payload codec](../../runtimes/traq/crates/wire/src/binary/payload.rs)
maps the kind index to a concrete node and selects source-backed text.

The parser contract carries the numeric values for document and inline parsing.
The TypeScript and Go bindings derive their mode constants from the Rust ABI.
Each operation names its request, response and projection result schemas.
The [Rust registry](../../../tools/contracts/rust/src/manifest.rs) records
both directions when a type has the same declaration for reading and writing.
Each protocol selects the directions used by its operations, including those
of transitively referenced helper types. The binding generators emit each
shared declaration once.

The Rust payload resolver assigns kind IDs and field positions from the
selected node catalogs. The wire build embeds its result from Cargo's
`OUT_DIR`. Assembly checks the exported `payloadLayout` against the host
schemas and the actual layout embedded in Wasm.

The [frame contract](../../protocol/crates/frame/src/lib.rs) supplies layout
limits to the Rust resolver and the generated TypeScript, Go and Kotlin codecs.
A catalog holds up to 65,536 kinds with zero-based 16-bit IDs. Each payload
has at most 32 levels, counting the root as one. Array elements, nullable
values, record fields and choice branches each add a level. Schema references
resolve at the depth of the referring field. Kind names and field names must
be nonempty and unique within their catalog or record.

The semantic contract ID covers the ABI, node and processing schemas,
binary layout, `sourceText` mapping, grammar catalog and limits. The catalog includes supported order names
and each plugin's available variant names. The contents of the selection
and rule-order files contribute to the [Wasm source fingerprint](../../runtimes/traq/crates/wasm/build.rs).
Changing the v1 selection alone changes that fingerprint while preserving
the contract ID.

Each operation references its request and response schema. Identity resolves
those references per operation, so moving a schema to a different operation
changes the ID while renaming a generated type does not. Processing helper
types contribute through the operations that use them.

The Wasm SHA-256 identifies the exact artifact. The traQ runtime build
binds the contract ID into Wasm and records the artifact metadata in
`dist/contract.json`. Matching IDs establish compatibility. Authenticating
the artifact requires a separate trust mechanism.

`createRuntime` caches the compiled module. Each runtime owns its configured
sessions. A parser compiles its grammar when created. Plain-text rendering
and extraction retain a snapshot of their options. A standalone instance
is allocated on the first direct call. The Go binding serializes calls to a
session and runs host callbacks after releasing its lock.

Disposal closes all owned sessions and can be repeated. Host documents and
results outlive the runtime. Domain errors leave the session reusable. A trap
is reported to the caller. The next request creates a fresh instance and
restores the configuration. An invalid envelope, frame, or projection count
closes the affected session. Extension decoders run on owned results after
these checks. They can reenter the session, and their failures leave it usable.

## Analysis and presentation

Applications can reuse an output definition across compatible runtimes.
`grammar.withOutput(output)` prepares native jobs and synchronous host
transformations. Rust parses once and returns a tree when an output requests
one. The host validates the reply against the original Markdown and shares
the document among callbacks. For an existing tree, `runtime.prepare(output)`
creates a processor that evaluates the same jobs on the supplied document.

The traQ runtime prepares one consumer per distinct projection configuration.
During each call it computes and serializes the first occurrence, then copies
those bytes for repeated slots. Every slot counts toward the response size
limit and each decoder receives its own result. Reusing an output definition
also avoids duplicate slots in the SDK plan.

The traQ profile derives message outputs from a single AST input. The SDK
evaluates shared input steps once per parse, even inside nested combinations.
Standard and condensed views use separate handler registries and share one
link policy cache with the resource list and trailing link flag. A new parse
or explicit `view.prepare(document)` creates a fresh cache. Each renderer passes
the final markup to its serializer. DOM serializers defer mount callbacks to
the host and own cleanup for each mounted element.

`ast.withSyntax()` binds marker and content spans to owned nodes.
The [marker contract](../../protocol/crates/wire/src/source_syntax.rs) uses `kind` as its
discriminator. Every marker carries spans, and `prefix` also requires `columns` and `text`.
Detached markers use the same validation as markers attached to nodes.
[`editor-core`](../../editor/core) translates UTF-8 spans to UTF-16 ranges
against the exact text passed to the parser. The [traQ editing adapter](../../editor/traq) supplies
`createMarkdownServices` to connect the host's parser and renderer to the
editor. The host manages their lifetimes.

## Source, limits, and persistence

Source APIs preserve BOM, CRLF, NUL, and Unicode while checking byte boundaries.
For TFMB frames, the runtime's `sourceText` metadata identifies a node kind
and string field that may borrow the original text. SDKs validate this
mapping against the advertised layout and read flagged values using the
node's byte span.
Reference embedding checks all candidate spans and original text before any
lookup callback runs, then applies disjoint source edits.

Transport limits and document limits are distinct: the Wasm input buffer accepts
1 MiB of request JSON, while source text is limited to 64 KiB. Documents also
bound payload bytes, nodes, and nesting. Output and parser work are bounded
independently. Generated artifact metadata records the applicable limits.
TypeScript request encoding checks plain data properties, Unicode, nesting, and
the encoded byte budget before allocating the Wasm input. It does not invoke
application getters or serialization hooks. Rejected requests retain their typed
error code and operation, and leave the session available for subsequent calls.

Store source text and its grammar version, and parse with that version when
reading it. Serialized ASTs are not a persistence format. Changes to the
unreleased contract and internal layout need no legacy API shim.
