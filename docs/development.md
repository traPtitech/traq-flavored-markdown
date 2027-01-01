# Development guide

This guide covers local setup, builds, generated artifacts, and workspace
layout.

## Prerequisites

Install the Node version in `.node-version`, Bun from `package.json`'s
`packageManager`, Go and npm from `.github/toolchains.json`, and rustup.
`rust-toolchain.toml` pins Rust, its components, and the Wasm target. CI reads
these same declarations through `.github/actions/setup-toolchains`; run
`node tools/workspace/toolchains.ts` to print them locally. On Windows,
install the MSVC C++ build tools; neither WSL nor Bash is required.

The [Kotlin examples](../examples/traq/README.md) use JDK 21 and a C++17
compiler for the JNI bridge. The Gradle Wrapper builds the native runtime.

From the repository root, install dependencies and prepare all artifacts:

```sh
bun install --frozen-lockfile
bun run build
bunx playwright install chromium
```

## Commit hooks

This repository uses [Husky](https://typicode.github.io/husky/) and
[lint-staged](https://github.com/lint-staged/lint-staged) to format and lint
staged TypeScript, JavaScript, and documentation files before each commit.

After installing dependencies, initialize the hook once:

```sh
bun run husky:prepare
```

After that, commit as usual.

## Common commands

| Command                       | Purpose                                                                  |
| ----------------------------- | ------------------------------------------------------------------------ |
| `bun run format`              | Apply Prettier, rustfmt, gofmt, and ktlint                               |
| `bun run format:check`        | Check formatting without changing files                                  |
| `bun run format:kotlin`       | Format Kotlin sources and Gradle Kotlin scripts                          |
| `bun run format:kotlin:check` | Check Kotlin formatting without changing files                           |
| `bun run lint:check`          | Run ESLint without changing files                                        |
| `bun run generate`            | Update tracked bindings and the bundled Go Wasm                          |
| `bun run build`               | Verify bindings and build TypeScript, Wasm, and CSS in dist              |
| `bun run build:checked`       | Build and verify generated sources and the committed Go Wasm             |
| `bun run check:workspace`     | Check Rust, Go and TypeScript dependency boundaries                      |
| `bun run check:editor`        | Rebuild TypeScript and run unit, Engine and Vue tests with existing Wasm |
| `bun run build:typescript`    | Build TypeScript from checked-in bindings without Cargo or Wasm          |
| `bun run test:unit`           | Run pure TypeScript and contract unit tests                              |
| `bun run typecheck`           | Type-check all TypeScript packages                                       |
| `bun run test`                | Run TypeScript, Rust, Go, corpus integration, and browser tests          |
| `bun run test:browser`        | Check rendered DOM, CSS, and corpus viewer behavior in Chromium          |
| `bun run check`               | Check builds, tests and formatting, including Kotlin formatting          |
| `bun run examples`            | Run all public API examples                                              |

Root commands operate on every public package. Package commands, such as
`bun run --cwd packages/sdk test`, are useful during iteration after the root
build has prepared their dependency outputs. Build before running individual Wasm
or Go tests.

For Kotlin JVM tests and examples, also run `./gradlew jvmTest :examples:jvmRun`. See [testing](testing.md) for platform checks.

Use JDK 21 for Kotlin formatting. Both commands include the `buildSrc` build.
The Gradle Wrapper resolves ktlint from the
[version catalog](../gradle/libs.versions.toml). The repository
[EditorConfig](../.editorconfig) allows wildcard imports. Gradle skips
`Generated*.kt` files owned by the contract generators.

Workspace commands live in `tools/workspace`. Add shared developer and CI
commands to the root `package.json` and invoke them with `bun run`.

## Build and generated artifacts

Rust is the source of truth for payload types, validation, presets, and
processing contracts. TypeScript bindings are authored in TypeScript; emitted
JavaScript and declaration files are build outputs. Do not hand-edit generated
TypeScript or Go sources.

Run `bun run generate` to refresh tracked bindings and the embedded Go Wasm module.
Each package exposes a `build:ts` command for its JavaScript and declarations.
The workspace checks the requested dependency graph before cleaning outputs.
Both build modes use the same package order. `build:typescript` uses committed
bindings and preserves existing CSS, Wasm and metadata.

The full build performs these steps.

1. Exports Rust contracts and compares the expected bindings with the tracked sources.
2. Compiles TypeScript packages in dependency order.
3. Builds the traQ Wasm artifact, JavaScript, declarations, and CSS, then writes
   `packages/runtimes/traq/dist/contract.json` with the artifact digest.

The editor engine builds `base.css`, `theme.css` and `style.css`. The Vue adapter
publishes the same styles under its own package name. After a workspace build,
run `bun run --cwd packages/editor/vue dev` to serve the
[task reference demo](../packages/editor/vue/examples/tasks).

The [Rust contract resolver](../tools/contracts/rust/src/resolution.rs)
translates Schemars output into named definitions, field constraints, defaults
and tagged unions. It checks local references and rejects conflicting declarations.
The TypeScript, Go and Kotlin generators consume this resolved model.

Cargo derives the traQ payload layout from the same model and writes
`payload-layout.json` in the traQ processing service's `OUT_DIR`. Assembly checks
the layout embedded in Wasm against the exported layout and host declarations,
including the numeric kind IDs.

Generated sources belong to each package. Intermediate Rust contracts are under
`target/` and distributable outputs are in the package's `dist/` directory. Changes to Rust
inputs, including their paths, can change source provenance. Three identities
serve separate purposes: `contractId` hashes the normalized artifact contract,
`sourceFingerprint` identifies the Rust build inputs, and SHA-256 identifies
the exact Wasm bytes. The SDK's `protocolId` tracks the parser's ABI and wire
schemas. Each configured session verifies the artifact's `contractId`. The
distribution check compares ABI and source provenance across builds. The
SHA-256 digest identifies the exact bytes of one artifact.

Generators return an `OutputManifest` containing each owner, repository-relative
path, and source text. One writer formats outputs before replacement and records
managed paths in `.generated-outputs.json`. Replacing an owner's outputs removes
only its retired managed files; unrelated files are preserved. The generated
check emits into an isolated directory and compares the complete output sets
without writing to the checkout. Each package has its own contract prerequisite.
TypeScript, styles, and runtime Wasm have separate tasks. The Wasm task writes
`parser.wasm` and `contract.json` from the same verified build. Each dependency
is visited once. Selecting `core` never generates the SDK or plugins.

Use the following commands when working on contracts or generated bindings:

```sh
bun run generate
bun run generate:bindings
bun run generate:bindings core
bun run generate:bindings plugin-commonmark
bun run generate:bindings plugin-extensions
bun run generate:bindings plugin-traq
bun run generate:bindings sdk
bun run check:generated
bun run build:corpus
```

After changing a Rust contract, run `bun run generate`, review the generated diff,
then run `bun run check`. The SDK generator exports the shared parser contract
to `target/parser-contract/contracts.json` through the `markdown-runtime-abi-wasm`
crate. The traQ profile generator runs `export-traq-recipes` to resolve the minimal,
CommonMark and traQ v1 selections for the host bindings. The traQ runtime
generator exports its assembled contract to `target/node-contracts/contracts.json`.
The build checks each requested package's
bindings in a temporary directory. Use `generate:bindings` for source-only work.

## Workspace layout and dependencies

Rust crates share the root Cargo workspace and lockfile. Root
`workspace.dependencies` declares cross-package paths; crates inside one package
may use relative paths. No sibling checkout or local Cargo patch is needed.

The root Go module distributes `tfm` and the Go packages under `packages/`.
`go.work` connects the root module with the example and integration test
modules. It resolves their release version to this checkout. Run
`bun run check:go-mod-tidy` to check each manifest before publication.

Each entry in `tools/workspace/descriptor.ts` defines an owner, its directory
and its allowed dependencies. An owner with an `npm` field also publishes a
package. For example, `editor-engine` publishes `@traq-flavored-markdown/editor`.
The build reads dependencies and stylesheet tasks from each package manifest.
Register package-specific binding generators and their input requirements in
`tools/workspace/generation/registry.ts`. The `plugin()` entries in `descriptor.ts`
supply their node group to the shared plugin generator.

`bun run check:architecture` validates direct dependencies against the owners
in `tools/workspace/descriptor.ts`. The adapters translate npm manifests, Go
production imports, Cargo metadata and Kotlin main source sets into the shared
graph in `tools/workspace/module-graph.ts`. Each adapter resolves external
dependencies before handing the graph its workspace edges.

The TypeScript check also verifies direct declarations and public package
exports for source files, tests and examples. Rust checks apply the capability
restrictions in `tools/workspace/crate-policy.ts` to declared dependencies and
to the Cargo tree resolved separately for each production crate.
Run `./gradlew :checkKotlinArchitecture` for just the Kotlin checks.

`tsconfig.base.json` defines common language and strictness options.
`tsconfig.portable.json` supplies browser-independent Web platform APIs.
The SDK and editor core use `tsconfig.build.base.json` for portable declarations.
The editor engine adds DOM types. The Vue adapter uses `tsconfig.browser.json`
with Vite and `vue-tsc` to build components and declarations.
`tsconfig.tooling.json` enables Bun for commands and tests. The root typecheck
runs each package's `typecheck` script in dependency order. Each package checks
its production and test configurations through `tools/workspace/typecheck-package.ts`,
except the Vue adapter, which runs `vue-tsc` on components, tests and examples.
The corpus separately checks its browser viewer and all source and test files.

After dependency changes, rebuild and inspect generated contract diffs. Corpus
dependencies stay in `tools/corpus`; shared formatters, linters, and compiler
tools stay at the repository root.

The `@typescript/native` alias selects the latest stable TypeScript 7 compiler.
The `typescript` alias uses Microsoft's `@typescript/typescript6` compatibility
package because typescript-eslint still requires the TypeScript 6 JavaScript
API. Both builds and package-consumer checks use the native compiler.

The root ESLint override makes the React plugin's older peer range use the
same ESLint version as the rest of the workspace. Run the full lint and test
suite before changing this override. Bun keeps its seven-day release-age gate
for other packages; the exceptions in `bunfig.toml` allow the reviewed, pinned
updates, including the markdown-it security fix and vite-plugin-singlefile's
removal of the vulnerable braces dependency.

Bun 1.4.3's age exemptions match package names. Each exception also has an
exact root override so a fresh install cannot select an unreviewed future
version. The installation policy tests keep these overrides synchronized with
the workspace pins and retain script blocking and the default age gate.

Markdown URL handling uses `fluent-uri` for authority parsing and
`percent-encoding` for escaping and label decoding. Parsing only the authority
allows Markdown paths to retain spaces and malformed percent escapes until
they are encoded. Hostname recoding preserves the existing Punycode policy;
unparseable authorities remain literal and are escaped without losing input.
IPv6 authority brackets remain literal while path brackets are escaped.
This replaces the Rust `mdurl` dependency and removes its old
`idna` dependency without maintaining a local copy or an advisory exception.
