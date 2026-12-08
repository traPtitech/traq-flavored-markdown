# traQ-Flavored Markdown

Markdown parsing, rendering and extraction for traQ, implemented in Rust with
TypeScript and Go bindings. The repository groups code by responsibility, then
by language within each package.

| Directory                                                            | Responsibility                                                    | npm package                                 |
| -------------------------------------------------------------------- | ----------------------------------------------------------------- | ------------------------------------------- |
| [packages/core](packages/core/README.md)                             | Grammar-independent AST, parser, renderer, extractor and codec    | `@traq-flavored-markdown/core`              |
| [packages/plugins/commonmark](packages/plugins/commonmark/README.md) | CommonMark grammar, contracts, and rendering                      | `@traq-flavored-markdown/plugin-commonmark` |
| [packages/plugins/extensions](packages/plugins/extensions/README.md) | Optional tables, math, mark, strikethrough, and linkify           | `@traq-flavored-markdown/plugin-extensions` |
| [packages/plugins/traq](packages/plugins/traq/README.md)             | traP references, stamps, spoilers and their rendering/extraction  | `@traq-flavored-markdown/plugin-traq`       |
| [packages/sdk](packages/sdk/README.md)                               | traQ presets, presentation, Wasm and SDK distribution             | `@traq-flavored-markdown/sdk`               |
| [packages/vue-editor](packages/vue-editor/README.md)                 | Vue reference input with host-owned reference data and completion | `@traq-flavored-markdown/vue-editor`        |

## Install from npm

Use Node 26 with npm 12.2.1. Most applications only need the SDK:

```sh
npm install @traq-flavored-markdown/sdk
```

npm installs the SDK's peer dependencies, so that command includes the core and
plugin packages once they are available on the public registry. Install a lower
layer directly only when composing a custom integration:

```sh
npm install @traq-flavored-markdown/core
npm install @traq-flavored-markdown/plugin-commonmark
npm install @traq-flavored-markdown/plugin-extensions
npm install @traq-flavored-markdown/plugin-traq
```

Plugins are composable syntax and AST processing components. Core has no dependency
on a concrete plugin; the SDK selects and combines plugins for traQ. Each package keeps its
Rust crates, TypeScript implementation and Go module together. The npm names are
independent of directory names; Go module paths follow their directories.
They can be installed and composed independently, but release with one shared version.

When upgrading from a release that used the `<name>-plugin` naming convention,
update direct dependencies and import specifiers to `plugin-<name>`.

The Vue editor is a browser integration package. Its reference payloads and
completion UI are supplied by the host; the standalone task example uses no
traQ application stores or entity types. It depends on the SDK, while the SDK
and lower layers remain independent of Vue and Tiptap.

## Development

Install workspace dependencies, then run the full local check:

```sh
bun install --frozen-lockfile
bun run check
```

See [CONTRIBUTING](CONTRIBUTING.md) for the development, verification, and
release guides. The SDK package contains the public API and runnable examples.
