# traQ-Flavored Markdown

Parse traQ messages, render Markdown and extract attachments and mentions.
The Rust engine powers the TypeScript, Go and Kotlin bindings.

## Get started

| Language   | Application entry point                                                                             | First example                                                             |
| ---------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| TypeScript | `@traq-flavored-markdown/traq`                                                                      | [Parse a message](examples/traq/typescript/00_parse.ts)                   |
| Go         | `github.com/traPtitech/traq-flavored-markdown` (package `tfm`)                                      | [Parse a message](examples/traq/go/00_parse/main.go)                      |
| Rust       | [`traq_markdown`](packages/runtimes/traq/crates/traq-markdown/README.md)                            | [Parse a message](examples/traq/rust/00_parse.rs)                         |
| Kotlin     | [`jp.traq.markdown.runtime.traq`](packages/runtimes/traq/kotlin/README.md#use-from-another-project) | [Parse a message](examples/traq/kotlin/src/commonMain/kotlin/00_parse.kt) |

See the [example runner](examples/traq/README.md) for commands in each language.
The npm packages and the Go module share a release version.

## Install from npm

```sh
npm install @traq-flavored-markdown/traq
```

The same import loads the bundled parser in browsers, Node.js and Bun.
Compile the grammar once and reuse the parser across messages.

```ts
import { createRuntime, plainText, v1 } from '@traq-flavored-markdown/traq'

using runtime = await createRuntime()
using grammar = runtime.compile(v1)
using parser = grammar.withOutput(plainText())

console.log(parser.parse('**Release notes**')) // Release notes
```

- [Choose an output](docs/public-api.md) to get a typed AST, combine results
  or process an existing document.
- [Extract attachments and check mentions](examples/traq/typescript/01_process.ts)
  in one parse, or [resolve names in a draft](packages/runtimes/traq/README.md#edit-references).
- [Render HTML](examples/traq/typescript/02_render.ts) with the traQ profile.
- [Customize the grammar](packages/sdk/README.md#customize-a-grammar)
  by selecting plugins and their variants.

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

## Packages

See the [architecture guide](docs/architecture.md) for how these packages depend on one another.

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
