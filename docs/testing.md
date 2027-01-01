# Testing and compatibility

Run `bun run check` before submitting a broad change. CI runs TypeScript,
corpus and package checks on Ubuntu and Windows. Both platforms also verify
Rust, Go and TypeScript dependency boundaries. Gradle checks Kotlin production
dependencies in the Ubuntu JVM job. CI runs the [public examples](../examples/traq)
in all four languages. Run them locally with `bun run examples` after building
the workspace.

`bun run test:rust` first builds each workspace library independently with every
combination of its declared features, then runs the workspace tests and doctests
with all features. Independent builds catch missing dependency-feature
propagation that workspace feature unification can otherwise hide.

`bun run lint:rust` runs Clippy for all workspace targets and features. Its Node
runner sets `CARGO_BUILD_WARNINGS=deny`, enforcing warning-free CI with Cargo
1.97+ without changing compiler flags or invalidating build caches. CI uses the
same runner.

Every Rust crate inherits the selected lint policy from `workspace.lints` in
the root `Cargo.toml`. The policy favors named module files, explicit lifetimes
in type paths, documented lint exceptions, checked use of self-returning APIs,
and `find_map` for the first matching conversion. Keep exceptions as narrow as
their reason permits. Use `expect` when a warning should remain present; use a
reasoned `allow` when a shared file legitimately differs across build targets.

## Choose the smallest useful check

| Change                     | Check                                                                |
| -------------------------- | -------------------------------------------------------------------- |
| Formatting-only change     | `bun run format:check`                                               |
| TypeScript implementation  | `bun run typecheck` and the relevant package test command            |
| Rust contracts or grammar  | `bun run generate`, review generated files, then `bun run check`     |
| Go or Wasm behavior        | Build first, then run the affected Go tests                          |
| Go module dependencies     | `bun run check:go-mod-tidy`                                          |
| Go module distribution     | `bun run check:go-consumer` after building the SDK                   |
| Go concurrency             | `go -C packages/sdk/go test -race ./...` with a supported C compiler |
| Native Kotlin bindings     | [Gradle tests for JVM, Android, and iOS][kotlin-tests]               |
| Published API or packaging | `bun run check:package`                                              |
| Parser compatibility       | Fixture tests and, where appropriate, corpus comparison              |
| HTML, CSS, or viewer state | `bun run test:browser` after building all packages                   |
| Browser editor or Vue      | `bun run check:editor` and `bun run test:vue:browser`                |

[kotlin-tests]: ../packages/runtimes/traq/kotlin/README.md#build-and-test

`check:package` installs each npm archive in isolation. The expected public
paths live in [package-exports.ts](../tools/workspace/checks/package-exports.ts).
Update these expectations alongside deliberate changes to package entry points.
The consumers exercise declarations, AST parsing, HTML and CSS, and compare
the Wasm digest with both the installed contract and the original build.
The [standalone application](../tests/package-consumer/runtime-traq.ts)
checks the bundled runtime members, output sharing and processor reuse. Its
TypeScript file list must stay independent of the SPI entry points. Update the
consumer alongside deliberate changes to the public runtime interface.
See [Public API and runtime integration](public-api.md) for the API boundaries.

A separate Vue consumer installs only `vue`,
`@traq-flavored-markdown/traq`, `@traq-flavored-markdown/editor-traq`
and `@traq-flavored-markdown/editor-vue` as
direct dependencies. It type-checks the component props and runs the editor
with the bundled parser in Bun and Node.js.

Go tests execute the tracked Wasm. If the artifact changes, use `-count=1` for an
individual Go test invocation to avoid stale cache results.

`check:go-mod-tidy` runs `go mod tidy` on a temporary copy of each workspace Go
module's manifest with `GOWORK=off`. It reports the expected `go.mod` when
dependencies need updating. Local replacements in the temporary copies let the
check resolve the root module before the release tag exists.

`check:go-consumer` creates a temporary module with `GOWORK=off`. It checks
the standalone SDK's dependency graph, then exercises the root `tfm` package,
typed plugin payloads, and bundled Wasm. CI tests the Wasm from the checkout.
The release workflow runs the check against the local release candidate before
tagging. See the [release guide](maintainers/releasing.md) for the optional
remote check.

## Generated sources

When generation stops after adding a new output, repeat the same generation
command. The workspace checks the previous index, planned ownership and new
file contents against `.generated-outputs.pending.json` before resuming.
A modified addition requires resolving the local edit first.

`bun run check:generated` generates into an isolated directory and compares all
managed output paths and contents with the checkout. The full check performs
the same check and compares the tracked Go Wasm's source fingerprint, semantic
contract, and ABI with the newly built SDK artifact. Generated TypeScript, Go,
and Kotlin files and `packages/runtimes/traq/go/parser.wasm` are committed.
Run `bun run generate` to update them and review the diff. Toolchains can
produce different binary hashes for the same source and ABI. The external
Go consumer loads the tracked bytes, compiles v1, parses a message, processes
its syntax document and checks resource cleanup.

The Wasm fingerprint covers runtime sources and their build inputs. Put tests
of the public wire and grammar APIs in [the Wasm integration tests](../packages/runtimes/traq/crates/wasm/tests)
so fixture changes stay independent of runtime provenance. Keep tests of
private state next to the implementation.

## Resource-specific suites

`bun run test:typescript` runs the unit, assembly, codegen, workspace and Wasm
suites, followed by the editor engine and Vue tests. The [suite definitions](../tools/workspace/testing/suites.ts)
declare the resources each suite needs. The workspace and corpus runners
classify every `.spec.ts`, `.test.ts`, `.spec.tsx` and `.test.tsx` file under
`packages`, `tools`, `tests` and `examples` before running the selected suites.
Each file must belong to exactly one group. Both Playwright projects share
their file patterns with this inventory.

Keep package-level
tests next to the package implementation. Put tests that assemble public packages in `tests/integration/typescript` or
`tests/integration/go`, and package installation probes in
`tests/package-consumer`. Choose the TypeScript suite according to the
resources the test reads. CI also validates direct imports and workspace package
exports in TypeScript tests and examples.

Run `bun run build` once to prepare the runtime Wasm. While editing the
TypeScript packages, `bun run check:editor` rebuilds their outputs before
running the unit, Engine and Vue suites together. This keeps the Engine
imported by Vue tests in sync with local changes. Repeat the full build
after changes to Rust or generated contracts.

Editor core tests run in the Bun unit suite. Engine and Vue `.test.ts` files
run in separate Vitest projects using jsdom. Vue component tests share the
engine's test helpers and access its implementation through the public
`@traq-flavored-markdown/editor` entry point.

| Command                    | Required resources                                                                                |
| -------------------------- | ------------------------------------------------------------------------------------------------- |
| `bun run test:unit`        | Built TypeScript and local fixtures; no Wasm or Go compiler                                       |
| `bun run test:assembly`    | Exported contracts, built packages, and CSS                                                       |
| `bun run test:codegen`     | Go compiler for temporary generated modules                                                       |
| `bun run test:workspace`   | Go module commands and temporary workspaces                                                       |
| `bun run test:wasm`        | Built packages and the runtime Wasm artifact                                                      |
| `bun run test:corpus`      | Built TypeScript packages, synthetic streams, and injected adapters                               |
| `bun run test:corpus:go`   | Independent Go worker plus synthetic SDK comparison after building Wasm                           |
| `bun run test:browser`     | Built packages and Chromium; DOM, CSS, adapter and viewer interactions                            |
| `bun run test:editor`      | Built packages and runtime Wasm for editor model, input, history and preview tests in jsdom       |
| `bun run test:vue`         | Built packages and runtime Wasm for Vue component tests in jsdom                                  |
| `bun run test:vue:browser` | Built packages; task demo and editor selection/Undo/IME in three browsers and two mobile profiles |

For the shortest independent loop, run `bun run build:typescript` and then
`bun run test:unit`. CI runs that loop in a separate job that does not install
Rust or Go. Compiler, workspace, and Wasm suites have explicit process budgets
and are not mixed into the pure runner.

Install Chromium once with `bunx playwright install chromium`. On Windows the
browser runner can also use an installed Edge or Chrome for local development.
CI installs Playwright's Chromium on Ubuntu. Browser fixtures use local synthetic
data and the built package modules; retained failure traces and screenshots live
in the ignored `test-results/` directory. The gallery checks plugin layout,
spoiler visibility, images, stamps, math/highlighting adapters, safe rendering,
and rendering both original and reparsed documents. Install all three engines with
`bunx playwright install chromium firefox webkit` for `test:vue:browser`.
That suite uses port 4181 and generic host fixtures; application-specific
references, completion, paste and posting remain covered in S-UI. The corpus tests exercise query controls,
bootstrap failures, and resource-isolated preview behavior in a real DOM.

## Fixtures and corpus

The unmodified CommonMark specification data has one copy in
[tests/fixtures](../tests/fixtures/README.md). Frozen traQ AST and plain-text
expectations live in [tests/fixtures/traq](../tests/fixtures/traq/README.md).
Do not regenerate compatibility expectations from the parser under test. Keep
their source, provenance, and attribution intact. For the unreleased v1 grammar,
review an intentional semantic change against its source and an independent
specification before editing individual expectations; record that review in the
fixture notes. Released grammar IDs retain their accepted meaning.

Fixtures contain no production messages or credentials. Private corpus data
belongs in ignored `.private` directories. The [corpus tool](../tools/corpus/README.md)
documents collection, comparison, synthetic samples, and its self-contained
report. Native Rust, Go/Wasm, TypeScript/Wasm and Kotlin/JVM run the frozen plain-text corpus.
TypeScript/Wasm covers extraction, and TypeScript covers HTML rendering.

Run `cargo test -p markdown-contract-export --test conformance` to check
[the shared wire cases](../tests/fixtures/contract-bindings.json) against
Rust's serde implementation and verify the [exported fixture](../tests/fixtures/README.md).
Run `bun run test:codegen` and `./gradlew :sdk:jvmTest` to exercise the same cases
with TypeScript, Go and Kotlin bindings generated from that fixture. Run
`bun run test:unit` for the TypeScript TFMB codec and wire identity checks.

The [Kotlin integration tests](../tests/integration/kotlin/src/jvmTest/kotlin/CompatibilityTest.kt)
check source spans, block and inline tree shapes and plain text with
`./gradlew :integration:jvmTest`. Run `./gradlew :core:jvmTest` for standalone document validation without
Rust. Run `./gradlew :sdk:jvmTest` to exercise the runtime SPI with an
in-memory backend and a custom schema. The SDK test build also runs Node on
[synthetic contracts](../tools/contracts/tests/kotlin-fixtures.ts) and compiles the
generated Kotlin with its JVM tests to exercise serialization and plugin bindings.
The `:runtime-traq:jvmTest` suite
compares TFMB frames from Kotlin with
the Rust parser output for both parse modes.

The [Kotlin mobile workflow](../.github/workflows/kotlin-mobile.yml) runs
Android host tests, packages both JNI libraries in the AAR and exercises the
packaged library on an x86_64 Android emulator. On macOS it
compiles for iOS devices and runs the common tests on the iOS simulator.
Run `./gradlew :runtime-traq:connectedAndroidDeviceTest` locally to test the
packaged Android library on a connected device or emulator.

## Property and performance checks

The grammar's generated-source tests compare normal parsing with syntax capture
and check recursive shape and UTF-8 span boundaries. Go document fuzzing checks
codec round trips and immutable snapshots.

Use the same machine and toolchain for performance comparisons. Build the
TypeScript packages before running the renderer benchmark.

```sh
cargo test -p traq-markdown-wasm --release benchmark_pipeline_stages -- --ignored --nocapture
cargo test --release -p traq-markdown-processing-service --lib benchmark_projection_slots -- --ignored --nocapture
bun packages/runtimes/traq/scripts/benchmark-sdk.ts
node packages/runtimes/traq/scripts/benchmark-source.ts
node packages/runtimes/traq/scripts/benchmark-renderer.ts
cd packages/core/go
go test ./ast -run '^$' -bench 'Benchmark(DecodeDocument|DocumentTransfer)$' -benchmem
go test ./ast -run '^$' -fuzz '^FuzzDocumentRoundtrip$' -fuzztime=30s
```

The native benchmark measures parse, syntax capture, codec, and processing stages
separately. The Bun SDK benchmark compares parsing with and without syntax
capture. The Node benchmarks measure parsing across source shapes and rendering
on pre-parsed trees. All three report median time per call and a checksum.
Node also reports V8 allocation per call. Compare checksums for the same
workload and sample counts before comparing timings. The Go transfer
benchmark measures frame decoding, reuse with the original layout, conversion
to another layout and validation against a receiving payload factory.
Timings depend on the host.

The engine's plain input model and reference codec require only built TypeScript.
Run `bun run --cwd packages/editor/engine test typescript/tests/model/editor.test.ts`
for that loop. Markdown fixtures add the real Wasm parser and renderer.
