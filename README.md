# traQ-Flavored Markdown

Markdown parsing, rendering and extraction for traQ, implemented in Rust with
TypeScript, Go, and [Kotlin Multiplatform](packages/runtimes/traq/kotlin/README.md)
bindings. The repository groups code by responsibility, then
by language within each package.

| Directory                                                            | Responsibility                                                   | npm package                                 |
| -------------------------------------------------------------------- | ---------------------------------------------------------------- | ------------------------------------------- |
| [packages/core](packages/core/README.md)                             | AST, grammar resolution, parser, renderer, extractor and codec   | `@traq-flavored-markdown/core`              |
| [packages/plugins/commonmark](packages/plugins/commonmark/README.md) | CommonMark grammar, contracts, and rendering                     | `@traq-flavored-markdown/plugin-commonmark` |
| [packages/plugins/extensions](packages/plugins/extensions/README.md) | Optional tables, math, mark, strikethrough, and linkify          | `@traq-flavored-markdown/plugin-extensions` |
| [packages/plugins/traq](packages/plugins/traq/README.md)             | traP references, stamps, spoilers and their rendering/extraction | `@traq-flavored-markdown/plugin-traq`       |
| [packages/protocol](packages/protocol)                               | Runtime, document frame and ABI contracts                        |                                             |
| [packages/syntax-support](packages/syntax-support/README.md)         | Shared Rust syntax conventions                                   |                                             |
| [packages/profiles/commonmark](packages/profiles/commonmark)         | CommonMark plugin selection and rule order for Rust              |                                             |
| [packages/profiles/standard](packages/profiles/standard)             | Opt-in extension registration and rule order for Rust            |                                             |
| [packages/profiles/traq](packages/profiles/traq/README.md)           | traQ v1 syntax selection, rule order, rendering and styles       | `@traq-flavored-markdown/profile-traq`      |
| [packages/sdk](packages/sdk/README.md)                               | Host bindings and grammar configuration                          | `@traq-flavored-markdown/sdk`               |
| [packages/runtimes/standard](packages/runtimes/standard/README.md)   | Rust runtime for CommonMark with optional extensions             |                                             |
| [packages/runtimes/traq](packages/runtimes/traq/README.md)           | Bundled traQ WebAssembly, native C ABI, and host bindings        | `@traq-flavored-markdown/traq`              |
| [packages/editor/core](packages/editor/core/README.md)               | Source analysis, edit plans and Markdown service contracts       | `@traq-flavored-markdown/editor-core`       |
| [packages/editor/engine](packages/editor/engine/README.md)           | Browser editor, selection, history and previews                  | `@traq-flavored-markdown/editor`            |
| [packages/editor/traq](packages/editor/traq/README.md)               | traQ syntax roles, previews and reference handling               | `@traq-flavored-markdown/editor-traq`       |
| [packages/editor/vue](packages/editor/vue/README.md)                 | Vue components and composables for the editor                    | `@traq-flavored-markdown/editor-vue`        |

## Install from npm

```sh
npm install @traq-flavored-markdown/traq
```

The same entry point loads the bundled parser in browsers, Node.js and Bun.
Choose the results once and reuse them across messages.

```ts
import {
  ast,
  combine,
  createRuntime,
  extractMessage,
  plainText,
  v1
} from '@traq-flavored-markdown/traq'
import {
  createMessageRenderers,
  createMessageView
} from '@traq-flavored-markdown/traq/renderer'

const origin = 'https://q.example.test'
const renderers = createMessageRenderers()
const view = createMessageView({ origin, renderers })
const output = combine({
  text: plainText({ origin }),
  extraction: extractMessage({ origin }),
  html: view.standard(),
  links: view.resourceLinks,
  nodeCount: ast.map(document => document.nodeCount)
})

using runtime = await createRuntime()
using grammar = runtime.compile(v1)
using parser = grammar.withOutput(output)
const { html, links, text, extraction, nodeCount } =
  parser.parse('**Release notes**')
```

An editor can pass its current `Document` to a processor prepared from the
same output. For example, the editor might already have a syntax tree for
an inline title.

```ts
using reader = grammar.withOutput(ast.withSyntax())
const title = reader.parseInline('**Draft title**')
using processor = runtime.prepare(output)
const preview = processor.process(title)
```

See the [SDK input guide](packages/sdk/README.md#choose-an-input) for examples in
TypeScript, Go, Kotlin and Rust.

The [traQ profile](packages/profiles/traq/README.md) provides `v1` as an
immutable grammar. [Choose a subset of plugins](packages/sdk/README.md#customize-a-grammar)
with `grammarOf` or derive a grammar from `v1` with `with` and `without`.
The [TypeScript examples](examples/traq/typescript) cover inline parsing, grammar
customization, syntax information and editing.

The npm packages and the Go module share a release version.

Go applications use the root package `tfm` from `github.com/traPtitech/traq-flavored-markdown`.
Import individual payload types from their [plugin packages](packages/plugins).
See [Go examples](examples/traq/go) for parsing, processing, and grammar customization.

## Add an editor

For a Vue application that renders traQ Markdown, install the runtime,
[traQ editing services](packages/editor/traq/README.md) and Vue adapter together.

```sh
npm install vue @traq-flavored-markdown/traq @traq-flavored-markdown/editor-traq @traq-flavored-markdown/editor-vue
```

The [Vue adapter](packages/editor/vue/README.md) exports `MarkdownEditor` and
the underlying `createEditor` API. Import
`@traq-flavored-markdown/editor-vue/style.css` for the default styles.
The [task example](packages/editor/vue/examples/tasks) shows how the host
defines references and completion suggestions.

Use `@traq-flavored-markdown/editor` to mount the editor directly in a browser.
For source analysis and edit planning in a worker or on the server, use
`@traq-flavored-markdown/editor-core`.

## Development

Install workspace dependencies, then run the local checks. Kotlin JVM and platform tests are listed in the [testing guide](docs/testing.md).

```sh
bun install --frozen-lockfile
bun run check
```

See [CONTRIBUTING](CONTRIBUTING.md) for the development, verification, and
release guides. See also the
[runnable examples](examples/traq/README.md).
