# Shared test fixtures

Unmodified 652 examples from John MacFarlane’s [CommonMark 0.31.2 specification](https://spec.commonmark.org/0.31.2/spec.json), licensed under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). SHA-256: `d431b29d97b6f73e69d547109cf5081578fac931e72afe95639ebe766c1b2a20`.

`contract-bindings.json` checks the TypeScript, Go and Kotlin bindings generated
from [one settings contract](../../tools/contracts/tests/conformance.ts). Each
case pairs an input object with its expected value after applying defaults.
A null expectation marks a rejected input. TypeScript preserves omission when
encoding and applies top-level defaults in the comparison. Go and Kotlin
decode the input and round-trip it through their JSON serializers.

`source-spans.json` tests BOM preservation, UTF-8 boundaries, slices and disjoint
edits across Rust, TypeScript, Go and Kotlin.

`tfmb-layout.json` checks the TypeScript layout compiler and Go SDK negotiation
against the same kind names, record fields, enum values, choice tags and source
text bindings. `wasm-limits.json` exercises the numeric limits that both SDKs
read when opening a Wasm artifact.

`document-limits.json` exercises the same nested document in Rust, Go,
TypeScript and Kotlin. The exact `usage` must pass. Each failure tightens
one limit and identifies the first rejected resource. The shared `location`
contains child indices and a UTF-8 byte range. For node counts, `tree`
identifies the parent reserving its children and `incremental` identifies
the first excess node. A flat table reports the document count at its header.
Streaming payload checks can stop before measuring the full `actual` value.

`document-structure.json` defines accepted and rejected SDK document shapes.
All entries have valid UTF-8 spans so failures isolate payload and child contracts:
leaf nodes, inline roles, list items, table headers and column widths. Pure
TypeScript validation, native Wasm operations and Go decoding consume the
same JSON. Kotlin tests these constraints with the typed builder in `ProfileTest`.

[traQ fixtures](traq/README.md) document frozen expectations shared by the Rust,
Go, TypeScript, and Kotlin suites.

The 2026-10-24 wire-name migration mechanically changed the structure fixture's
`generic.*` kind names to `extensions.*`. Validity, source spans, payload values,
and child order were preserved; the CommonMark specification data is unchanged.
