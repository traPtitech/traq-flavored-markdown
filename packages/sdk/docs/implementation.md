# SDK implementation notes

This guide describes the native/host boundary. The [SDK README](../README.md)
owns public usage examples.

## Ownership and generated contracts

Rust owns grammar composition, parsing, typed payloads, and semantic validation.
[The feature table](../../profiles/traq/crates/features/src/table.rs) joins each feature's shared
declarations, node contracts and implementation factories. The traQ profile
defines its syntax and plain-text selections independently. Optional Cargo
features keep the parser and renderer dependencies separate. The profile also
owns the frozen TLD policy passed to the configurable link recognizer.
[The node codec](../../runtimes/traq/crates/wire/src/nodes.rs) registers the
selected node contracts.

### Grammar configuration

Rust, TypeScript, Go and Kotlin share the [traQ v1 selection](../../profiles/traq/recipes/v1.json).
It specifies plugins, optional variants and the order name `traq/v1`.
The [profile catalog](../../profiles/traq/crates/features/src/profiles.rs)
maps that name to the standard order with [traQ insertions](../../profiles/traq/recipes/order-v1.json).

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

The [grammar compiler in Rust](../../protocol/crates/grammar/src/recipe.rs)
resolves the order and each selection in the runtime's catalog. It rejects unknown
names, unsupported variants and duplicate plugin entries in the request.
It filters each phase's ordered rules to the selected plugins and checks
that the resulting order covers their rules. Numeric IDs identify records
within a catalog. The configuration uses stable names throughout.

### Document contracts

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
restores the configuration. Malformed responses close the affected session.

## Analysis and presentation

`grammar.withOutput(combine(outputs))` prepares native jobs and synchronous
host transformations. Native jobs must be associated with the parser's runtime.
Rust parses once, evaluates the native jobs and returns the AST only when a host
callback requests it. The host binds the reply to the original Markdown,
validates its structure and passes the same document to every callback.

The traQ profile derives message outputs from a single AST input. The SDK
evaluates shared input steps once per parse, even inside nested combinations.
Standard and condensed views use separate handler registries and share one
link policy cache with the resource list and trailing link flag. A new parse
or explicit `view.prepare(document)` creates a fresh cache. Each renderer passes
the final markup to its serializer. DOM serializers defer mount callbacks to
the host and own cleanup for each mounted element.

`ast.withSyntax()` binds marker and content spans to owned nodes.
[`editor-core`](../../editor/core) translates UTF-8 spans to UTF-16 ranges
against the exact text passed to the parser. The traQ profile supplies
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
