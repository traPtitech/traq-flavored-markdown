# Markdown extensions

This owner supplies optional math, table, mark, strikethrough, and linkify
features. It is separate from CommonMark and from the traQ display profile.

Display math accepts `$$` after zero to three spaces of indentation, relative to
its enclosing list or quote. A closing `$$` followed only by whitespace closes
both single-line and multiline formulas; subsequent text stays outside the
formula. Indented and fenced code blocks retain their usual interpretation.

| Crate                           | Purpose                         |
| ------------------------------- | ------------------------------- |
| `markdown-extensions-contracts` | Typed extension node payloads   |
| `markdown-extensions-syntax`    | Optional syntax implementations |
| `markdown-extensions-text`      | Plain-text handlers             |

The TypeScript package `@traq-flavored-markdown/plugin-extensions` exports
`/nodes`, `/renderer`, and `/math`. `createHtmlPlugin({ math })` registers typed HTML
handlers. With no math adapter supplied, the handlers preserve escaped source.
Call `const math = createMathRenderer()` from `/math` once. Use `math.html` for
server rendering or pair `math.dom.render` with `math.dom.onMount` for browser
rendering. The [traQ adapters](../../profiles/traq/README.md#dom-and-trusted-types)
connect the DOM hook to the serializer. `katex` is an optional peer dependency.

Import `@traq-flavored-markdown/plugin-extensions/index.css` for the base markup
styles. KaTeX users also import `katex/dist/katex.min.css`. Generated `/nodes`
exports `schema`. Use `document.withSchema(schema)` to obtain a checked view before rendering.

Table column alignments belong to the table. Header rows and body rows are
distinct node kinds, and cells derive their presentation from the table and
their sibling index. External CSS applies alignment using `tfm-align-left`,
`tfm-align-center`, and `tfm-align-right`. Table, row, and cell handlers all use the core dispatcher,
so ancestry, handler replacement, omission, and child text replacement follow
the same rules as other nodes.

The implementation, Rust crates, generated Go package, codegen group, and
persisted node kinds consistently use `extensions`. The SDK chooses the feature
set and grammar precedence.
