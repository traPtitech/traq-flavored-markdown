# SDK implementation notes

This guide describes the native/host boundary. The [SDK README](../README.md)
owns public usage examples.

## Ownership and generated contracts

Rust owns grammar composition, parsing, typed payloads, and semantic validation.
[The feature table](../../profiles/traq/crates/features/src/table.rs) joins each feature's shared
declarations, node contracts, and implementation factories. Ordered profiles select
features and precedence independently. Grammar and plain-text assemblies use those
profiles; optional Cargo features
keep their parser and renderer dependencies separate. The traQ profile also owns
the frozen TLD policy passed to the configurable link recognizer.
[The traQ recipe](../../profiles/traq/recipes/v1.json) is shared by Rust, TypeScript,
Go and Kotlin. [The node codec](../../runtimes/traq/crates/wire/src/nodes.rs) registers the selected node
contracts. The bundled Wasm resolves recipes against its syntax registry.

A document is `{ source, children }`; a node is
`{ kind, span, data, children }`. Spans address UTF-8 bytes in the original
source. Node identities are independent of Rust type names and package paths.
CommonMark, optional extensions, and traQ contracts have separate owners.
Generated TypeScript `NodeDefinition` values combine kind, payload validator, role,
and child-structure constraints;
the profile publishes their wire union. The TypeScript host assembles its
`DocumentSchema` from the selected definitions and the Go host supplies the
selected payload factories.

The normalized contract model preserves request/response direction, defaults,
named references, and tagged unions. Request schemas use Rust deserialization
contracts; response schemas use serialization contracts. Unsupported constraints
and generated-name collisions fail generation. Output manifests define the
managed source files, so generation and stale-output checks use the same plan.

Payload guards alone do not validate tree shape or source spans. TypeScript
`Document` checks and owns an immutable snapshot before analysis or
rendering against an independent `DocumentSchema`. Parsing and processing return
this owner by default. Rust uses `Document` and borrows it as `&Document`; Go's
`Document` retains a read-only tree and checked wire snapshot. These values allow consumers to reuse the
boundary guarantee. User-owned mutable trees are not frozen or cached by identity.
Known parent constraints apply to custom nodes as well; custom TypeScript nodes
must declare their role before the context is validated. The Wasm wire codec
accepts the SDK's closed set of built-in contracts.

## Artifact identity and transport

[The parser contract exporter](../../protocol/crates/abi-wasm/src/contracts.rs) defines the
shared operations, argument shapes, required exports, and schemas for host bindings.
The traQ Wasm exporter uses that contract alongside the concrete node contracts,
grammar catalog, and traQ processing schemas. During assembly it verifies that
its parser contract matches the SDK contract. The TypeScript transport and core
Go binding use the generated descriptors. Each reply has exactly one outcome: `{ ok: value }` or
`{ error: { code, message, resource?, path?, offset?, span?, phase?, rule?, payloadType? } }`.
The generated error schema validates both host decoders; rule failures retain
their parser phase, registered rule, payload type, and source location.

The [SDK binding generator](../scripts/codegen/abi.ts) defines the host ceilings
and emits them for both TypeScript and Go. Each binding applies those ceilings
alongside the limits advertised by the Wasm artifact.

The semantic contract ID hashes the ABI, node and processing schemas, the rule registry,
and limits after projecting away documentation and generated type names.
Each operation references its request and response schema. Identity resolves
those references per operation, so moving a schema to a different operation
changes the ID while renaming a generated type does not. Processing helper types
must be reachable from an operation; they do not contribute duplicate schemas.
Source provenance identifies implementation inputs; the Wasm SHA-256
identifies the exact artifact. These serve different purposes. Contract matching
is a compatibility check, not a signature. The traQ runtime build binds the ID
into Wasm and records the artifact metadata in `dist/contract.json`.

`createRuntime` caches the compiled module. Each runtime owns its configured
sessions. A parser compiles its grammar when created. Plain-text rendering
and extraction retain a snapshot of their options. A standalone instance
is allocated on the first direct call. The Go binding serializes calls to a
session and runs host callbacks after releasing its lock.

Disposal closes all owned sessions and can be repeated. Host documents and
results outlive the runtime. Domain errors leave the session reusable. A trap
is reported to the caller. The next request creates a fresh instance and
restores the configuration. Malformed responses close the affected session.

## Analysis and presentation

`parser.process(source, outputs)` partitions the requested functions into native
jobs and host callbacks. Native jobs must be associated with the parser's runtime.
Rust parses once, evaluates the native jobs and returns the AST only when a host
callback requests it. The host binds the reply to the original Markdown,
validates its structure and passes the same document to every callback.

`createMessageView` uses the traQ profile's HTML handlers. Standard and condensed
views have separate registries. Both reuse link analysis for a document when
the display policy is static. A host-supplied link validator runs again for each
view operation. Reference labels and stamp URLs are resolved during rendering.

`parseWithSyntax` binds marker and content spans to owned nodes. The editor
adapter translates UTF-8 spans to UTF-16 ranges against the exact text passed
to the parser. The host owns the parser and renderer used for editing.

## Source, limits, and persistence

Source APIs preserve BOM, CRLF, NUL, and Unicode while checking byte boundaries.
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
