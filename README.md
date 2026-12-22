# traQ-Flavored Markdown

Markdown parsing, rendering and extraction for traQ, implemented in Rust with
TypeScript, Go, and [Kotlin Multiplatform](packages/runtimes/traq/kotlin/README.md)
bindings. The repository groups code by responsibility, then
by language within each package.

| Directory                                                            | Responsibility                                                    | npm package                                 |
| -------------------------------------------------------------------- | ----------------------------------------------------------------- | ------------------------------------------- |
| [packages/core](packages/core/README.md)                             | Grammar-independent AST, parser, renderer, extractor and codec    | `@traq-flavored-markdown/core`              |
| [packages/plugins/commonmark](packages/plugins/commonmark/README.md) | CommonMark grammar, contracts, and rendering                      | `@traq-flavored-markdown/plugin-commonmark` |
| [packages/plugins/extensions](packages/plugins/extensions/README.md) | Optional tables, math, mark, strikethrough, and linkify           | `@traq-flavored-markdown/plugin-extensions` |
| [packages/plugins/traq](packages/plugins/traq/README.md)             | traP references, stamps, spoilers and their rendering/extraction  | `@traq-flavored-markdown/plugin-traq`       |
| [packages/protocol](packages/protocol)                               | Shared grammar, document frame and ABI contracts                  |                                             |
| [packages/syntax-support](packages/syntax-support/README.md)         | Shared Rust syntax conventions                                    |                                             |
| [packages/profiles/traq](packages/profiles/traq/README.md)           | traQ v1 syntax selection, rule order, rendering and editor policy | `@traq-flavored-markdown/profile-traq`      |
| [packages/sdk](packages/sdk/README.md)                               | Host bindings and grammar configuration                           | `@traq-flavored-markdown/sdk`               |
| [packages/runtimes/traq](packages/runtimes/traq/README.md)           | Bundled traQ WebAssembly, native C ABI, and host bindings         | `@traq-flavored-markdown/traq`              |
| [packages/vue-editor](packages/vue-editor/README.md)                 | Vue reference input with host-owned reference data and completion | `@traq-flavored-markdown/vue-editor`        |

## Install from npm

```sh
npm install @traq-flavored-markdown/traq
```

The same entry point loads the bundled parser in browsers, Node.js and Bun.
Configure the processors once and reuse them across messages.

```ts
import { ast, combine, createRuntime, v1 } from '@traq-flavored-markdown/traq'
import { createMessageView } from '@traq-flavored-markdown/traq/renderer'

using runtime = await createRuntime()
const origin = 'https://q.example.test'
using grammar = runtime.compile(v1)
const renderer = runtime.createPlainTextRenderer({ origin })
const extractor = runtime.createMessageExtractor({ origin })
const view = createMessageView({ origin })

using parser = grammar.withOutput(
  combine({
    text: renderer,
    extraction: extractor,
    message: ast.map(document => view.prepare(document)),
    nodeCount: ast.map(document => document.nodeCount)
  })
)
const result = parser.parse('**Release notes**')
const html = result.message.renderStandard()
const links = result.message.resourceLinks
```

Use `grammar.withOutput(ast).parse(source)` to obtain an immutable `Document`.
`renderer.render(document)` and `extractor.extract(document)` reuse it.
The [traQ profile](packages/profiles/traq/README.md) provides `v1` as an
immutable grammar. [Choose a subset of plugins](packages/sdk/README.md#customize-a-grammar)
with `grammarOf` or derive a grammar from `v1` with `with` and `without`.
The [TypeScript examples](examples/traq/typescript) cover inline parsing, grammar
customization, syntax information and editing.

The npm packages and the Go module share a release version.

Go applications use the root package `tfm` from `github.com/traPtitech/traq-flavored-markdown`.
Import individual payload types from their [plugin packages](packages/plugins).
See [Go examples](examples/traq/go) for parsing, processing, and grammar customization.

The Vue editor is a browser integration package. Its reference payloads and
completion UI are supplied by the host; the standalone task example uses no
traQ application stores or entity types. It depends on the SDK, while the SDK
and lower layers remain independent of Vue and Tiptap.

## Development

Install workspace dependencies, then run the local checks. Kotlin JVM and platform tests are listed in the [testing guide](docs/testing.md).

```sh
bun install --frozen-lockfile
bun run check
```

See [CONTRIBUTING](CONTRIBUTING.md) for the development, verification, and
release guides. See also the
[runnable examples](examples/traq/README.md).
