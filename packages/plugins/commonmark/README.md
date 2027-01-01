# CommonMark plugin

This package provides CommonMark 0.31.2. It
owns its grammar, node contracts, and plain-text rendering, while the traQ profile
chooses which plugins form the traQ presets.

| Crate                           | Purpose                         |
| ------------------------------- | ------------------------------- |
| `markdown-commonmark-contracts` | Typed CommonMark nodes          |
| `markdown-commonmark-syntax`    | CommonMark syntax               |
| `markdown-commonmark-text`      | CommonMark plain-text rendering |

The crates can be used independently. Contract and syntax crates live together,
but a consumer that only reads nodes does not need a parser implementation.
Tables, math, mark, strikethrough, and linkify belong to the separate
[extensions owner](../extensions/README.md).

## Boundaries

This package depends on core and does not know about traP syntax, traQ presets,
or application policy. Those responsibilities belong to the traQ plugin and profile.

The TypeScript package exports generated node types and HTML renderers.
`createHtmlPlugin(options)` creates immutable CommonMark handlers. `createHtmlRenderer(options)` returns
a renderer that escapes raw HTML and applies the safe link and image policies
below. `createSpecHtmlRenderer(options)` returns a renderer for the CommonMark 0.31.2 HTML
specified by the 652 examples, including raw HTML, XHTML-style void tags, and
links with arbitrary valid schemes. **Do not render untrusted Markdown with
`createSpecHtmlRenderer()`**: specification HTML can contain executable markup and URLs.
Use `createHtmlPlugin(options)` or `createSpecHtmlPlugin(options)` when composing handlers
with the core `createRenderer()` function. A profile renderer passes
its display policy explicitly to `createHtmlPlugin(options)`. The Go
package `github.com/traPtitech/traq-flavored-markdown/packages/plugins/commonmark/go`
provides payloads and node factories generated from these Rust contracts.
Use `node.PayloadAs[T]()` to read a detached `*T`. A different payload type returns `nil, nil`.

`Link.form` describes the Markdown notation. `Link.destination.kind` describes
the destination before URL completion, and `Link.destination.url` is the
normalized value used for navigation and link validation. For example, the traQ
autolink `<//trap.jp>` has form `autolink`, destination kind `schemeRelative`,
and destination URL `https://trap.jp`.

The `createHtmlRenderer(options)` link policy accepts relative URLs and the `http`, `https`,
`mailto`, `ftp`, `tel`, `sms`, and `geo` schemes. Images accept relative, `http`,
and `https` URLs. A rejected link keeps its rendered label without an anchor.
Hosts can override
these defaults with `validateLink` and `validateImage`.

For `[![alt](image-url)](page-url)`, the outer URL determines the link target
and must pass the link policy. The link contains the image when the image policy
allows it, or its formatted label when the image policy rejects it.

A rejected image renders its formatted label. A rejected standalone image with a
nonempty URL links to that URL when it passes the link policy. Image links
with an empty label use `imageLinkLabel`, which defaults to `Image`.
Direct and reference images follow the same rules. Fallback labels retain inline
formatting and display descendant link labels as text. Displayed images use
plain text in their `alt` attribute.

A custom image handler can delegate to `renderImageLink(node.data, ctx, options)`
to use the same link and label rules. Supply `validateLink`, `imageLinkLabel`
and `linkAttributes` for that view.

A custom `highlight` callback returns `{ content, language?, caption?, preClass? }`
or `undefined` to use escaped source. The handler escapes string content and
composes `Html` content directly. It owns the surrounding `pre` and `code`.
Register a replacement for `definitions.CodeBlock` to change the block structure.
An empty `content` string is an explicit result. The optional
`@traq-flavored-markdown/plugin-commonmark/highlight` adapter exposes
`createHighlighter({ preClass, caption, autoLanguages })`. It snapshots
`autoLanguages` at creation. Use `null` to consider all registered languages or
`[]` to disable automatic detection. Explicit language names take precedence.
Install the optional `highlight.js` peer dependency when using `/highlight`.
The generic URL helpers are exported from
`@traq-flavored-markdown/core/html`. Generated `/nodes` exports a standalone
`schema`. Use `document.withSchema(schema)` to obtain a checked view before rendering.

Attribution and licensing for the 652 CommonMark examples are in the
[shared fixtures](../../../tests/fixtures/README.md).
