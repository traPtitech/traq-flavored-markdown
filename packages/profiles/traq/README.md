# traQ Markdown profile

Rust defines three immutable grammar values shared by all four languages.
The [CommonMark profile](../commonmark/crates/features/src/lib.rs) supplies
the core and full CommonMark selections. The [traQ profile](crates/grammar/src/presets.rs)
derives `v1` from CommonMark by removing HTML and adding extensions and traQ
plugins. For example, `traq/spoiler` uses `!!` to delimit hidden text.

The traQ rule order extends the [standard order](../standard/crates/features/src/lib.rs)
with phase-specific rules. The compiler filters this order to the selected
plugins and their required providers. Run `bun run generate` after changing
the Rust definitions to update the host bindings and bundled Wasm.

## Select syntax

Choose a grammar before opening a runtime. Both `minimal` and `v1` use the
`traq/v1` order. The full `commonmark` selection includes HTML and uses
the `commonmark` order.

| Language                                                                    | Core only       | Full CommonMark    | traQ v1    | Core with math                                                |
| --------------------------------------------------------------------------- | --------------- | ------------------ | ---------- | ------------------------------------------------------------- |
| [Rust](../../../examples/traq/rust/03_grammar.rs)                           | `minimal()`     | `commonmark()`     | `v1()`     | `minimal().with(extensions::math())`                          |
| [TypeScript](../../../examples/traq/typescript/03_grammar.ts)               | `minimal`       | `commonmark`       | `v1`       | `minimal.with(extensions.math)`                               |
| [Go](../../../examples/traq/go/03_grammar/main.go)                          | `tfm.Minimal()` | `tfm.CommonMark()` | `tfm.V1()` | `tfm.Minimal().Derive(tfm.WithPlugin(extensions.SyntaxMath))` |
| [Kotlin](../../../examples/traq/kotlin/src/commonMain/kotlin/03_grammar.kt) | `minimal`       | `commonmark`       | `v1`       | `minimal.with(MATH)`                                          |

CommonMark core supplies text, blank lines and paragraphs. Select additional
features such as `commonmark/heading` or `commonmark/emphasis` individually.
Selecting either `commonmark/link` or `commonmark/image` includes their shared
reference definitions automatically. The separate `traq/references` plugin
parses traQ's JSON references.

The [SDK guide](../../sdk/README.md#customize-a-grammar) covers plugin options
and custom selections. In Rust, pass a selection to `traq_markdown::Runtime::compile`.
The Rust profile also supplies the TLD policy for link recognition.

## Use the document schema

TypeScript exports all three grammars and `grammarOf` from both
`@traq-flavored-markdown/profile-traq` and `@traq-flavored-markdown/traq`.
The profile's `/nodes` entry point supplies the bundled document schema.
Applications can also compose node definitions from individual plugins
and pass their own schema to the SDK.

In Go, `traqprofile.RuntimeOptions()` supplies the bundled payload factory.
The Wasm module's `sourceText` metadata tells the TypeScript and Go SDKs
which field can borrow text from the original source.

In Kotlin Multiplatform, `jp.traq.markdown:profile-traq` exports `schema`,
the three grammars and `grammarOf` in `jp.traq.markdown.profile.traq`. The schema combines
`plugin-commonmark`, `plugin-extensions` and `plugin-traq` for building and
validating documents without a native parser. Each plugin owns its payload
types, schema and typed `Syntax` constants.

## Render a message

```ts
import { combine, createRuntime, v1 } from '@traq-flavored-markdown/traq'
import '@traq-flavored-markdown/traq/index.css'
import { definitions } from '@traq-flavored-markdown/traq/nodes'
import {
  createMessageRenderers,
  createMessageView,
  defineRenderPlugin,
  html
} from '@traq-flavored-markdown/traq/renderer'

using runtime = await createRuntime()
using grammar = runtime.compile(v1)
const links = defineRenderPlugin(handlers => {
  handlers.attributes(definitions.Link, { class: 'message-link' })
})
const important = defineRenderPlugin(handlers => {
  handlers.wrap(definitions.Strong, (_node, _ctx, next) =>
    html.element('span', { class: 'important' }, next())
  )
})
const plain = defineRenderPlugin(handlers => {
  handlers.replace(definitions.Strong, (_node, ctx) => ctx.renderChildren())
})

const renderers = createMessageRenderers({
  plugins: { shared: [links], standard: [important], condensed: [plain] }
})
const view = createMessageView({ origin: 'https://q.example.test', renderers })

using parser = grammar.withOutput(
  combine({
    body: view.standard(),
    preview: view.condensed({ omitTrailingLinks: [] }),
    links: view.resourceLinks,
    endsWithLink: view.endsWithStandaloneLink
  })
)
const message = parser.parse('**hello**')
```

The [renderer example](../../../examples/traq/typescript/02_render.ts) selects
several outputs from one view. Each parse checks each URL once per policy
for links, images and stamps. A later parse checks again.

`analyzeMessage()` exposes links in source order. Each entry in `links`
contains the original node, its target and its link form. `trailingLinks`
selects the consecutive standalone links at the end of the last paragraph.
Prepared messages reuse the selected nodes across renderings, and compute
replacement labels when the condensed view is first requested.

By default both views omit consecutive file and message links at the end of a message
when each link occupies its own line. Explicit Markdown links and links that
share a line with text stay in the body. Set `omitTrailingLinks: []` to keep all
links. The resource list includes omitted links and preserves repeated
occurrences in source order. It skips images, spoilers and code.

For an existing document, call `const prepared = view.prepare(document)`.
Use `prepared.renderStandard()`, `prepared.renderCondensed({ omitTrailingLinks: [] })`,
`prepared.resourceLinks` and `prepared.endsWithStandaloneLink`. To render
the full document or a subtree, use `renderers.standard.render(document, { roots: [node] })`.
Use `renderers.standard.output` or `createHtmlRenderer().output` to include a
complete rendering in `combine(...)` or `grammar.withOutput(...)`.
For attachments, citations and references, add `extractMessage({ origin })`
to the combined output.

### Customize HTML

Use `defineRenderPlugin` for each entry in a plugin list. It captures registrations
once, even when several renderers share a plugin.
Pass plugins to `createHtmlRenderer({ plugins: [links] })` for standalone
rendering. `createMessageRenderers` applies shared plugins to both renderers
before applying the plugins for each display. Reuse the pair across message
views with different origins. Each registration uses a definition to infer
the node payload.

- `handlers.add` registers a new definition. Extend the document schema with the same definition.
- The last `handlers.replace` selects the implementation for an existing node kind.
  Wrappers and attributes still apply when a view replaces a shared implementation.
- `handlers.wrap` receives a `next()` function. Later wrappers surround earlier ones.
- `handlers.attributes` accepts an object or a function of the node and context.
  It appends classes and rejects conflicting values for other attributes, including case variants.
  Use `replace` to take ownership of the entire element and its URL policy.

Return text or an `Html` value. Text, attribute values and separators are escaped.
Use `ctx.element(tag, attributes, ...children)` or `ctx.voidElement` for the
node's main element so attribute plugins can reach it. Use `html.element`
for supporting elements and `html.fragment` or `html.join` to combine values.
`html.raw` is reserved for markup the application trusts. Plugins choose the tags,
attribute names and URL policies, so install only trusted plugins.

Rendering callbacks run synchronously. Load reference and stamp data before
rendering, then supply lookup functions in `references.resolve` and
`stamps.resolve`. Return `undefined` to keep the original label or stamp text.

A highlighter supplies `{ content, language?, caption?, preClass? }` or
`undefined`. The code block handler builds the surrounding `pre` and `code`
elements. Use `handlers.replace(definitions.CodeBlock, …)` for a custom structure.

### DOM and Trusted Types

```ts
import { type HtmlPolicy, dom } from '@traq-flavored-markdown/traq/adapters'
import {
  createMessageRenderers,
  createMessageView
} from '@traq-flavored-markdown/traq/renderer'

function renderMessages<T>(origin: string, policy: HtmlPolicy<T>) {
  const serialize = dom({ policy }).onMount(host => {
    const onClick = () => console.log('Message clicked')
    host.addEventListener('click', onClick)
    return () => host.removeEventListener('click', onClick)
  })

  const renderers = createMessageRenderers({ serialize })
  return createMessageView({ origin, renderers })
}
```

Serializers, HTML policies, mount hooks and their cleanups run synchronously.
For a generic wrapper, accept a
`SynchronousSerializer<T>` from `@traq-flavored-markdown/traq/renderer`.
Both direct rendering and parser outputs throw a `TypeError` if the serializer
returns a promise or another object with a callable `then` method.

The default serializer returns a string. Use `trustedHTML(policy)` to return
the policy's value directly. With `dom({ policy })`, the result exposes that
value as `.html` and provides `.mount(element)`. The application owns the policy
and sanitization. Each policy receives the final markup once per rendering.
Use `dom()` for a string-backed mount where the host accepts strings.

Keep the handle returned by `mount` and call `handle.dispose()` when the host
is removed. The same result can be mounted in several hosts. Replacing the
content of one host runs its previous cleanups in reverse order. A stale
handle leaves newer content intact. Each `onMount` call returns a new serializer.

For syntax highlighting and math, install `highlight.js` and `katex`, load their
stylesheets and configure the adapters once. The DOM adapter renders KaTeX when the host is mounted.
Keep the math placeholders and their `data-tfm-math` attributes in the
application's policy.

```ts
import { createHighlighter } from '@traq-flavored-markdown/plugin-commonmark/highlight'
import { createMathRenderer } from '@traq-flavored-markdown/plugin-extensions/math'
import {
  type HtmlPolicy,
  createPresentationAdapters,
  dom
} from '@traq-flavored-markdown/traq/adapters'
import {
  createMessageRenderers,
  createMessageView
} from '@traq-flavored-markdown/traq/renderer'

const adapters = createPresentationAdapters({
  createHighlighter,
  createMathRenderer
})

function createRichMessages<T>(origin: string, policy: HtmlPolicy<T>) {
  const renderers = createMessageRenderers(adapters.dom(dom({ policy })))
  return createMessageView({ origin, renderers })
}
```

Use `createHtmlRenderer(adapters.html)` for server-rendered KaTeX with inline
styles. For a policy result, pass `{ ...adapters.html, serialize: trustedHTML(policy) }`.
Pass other renderer settings alongside the adapter options, for example
`{ ...adapters.dom(serialize), images: { domains: ['example.org'] } }`.

The factories run once per adapter set. Standard and condensed math use
separate settings. The condensed renderer always uses inline display mode.
Each call to `adapters.dom(serialize)` adds both mount hooks to a new serializer
and preserves the original serializer's hooks and policy.

Tables and stamps use external CSS, with SVG fill for color stamps.

## Display policy

The TypeScript traQ renderer escapes raw HTML. Its default link policy
allows relative destinations and common schemes including `tel`, `sms` and `geo`.
The CommonMark plugin's `createSpecHtmlRenderer()` follows specification examples
and can emit executable markup. Reserve it for trusted inputs.

traQ's `spacing` syntax preserves additional blank lines with their source spans
and container structure. Empty quote visibility is a presentation choice: the
standard traQ renderer supplies a line break without inserting an AST node.
Links and both direct and reference images use CommonMark parsing. URL encoding
belongs to parsing; URL scheme and image domain restrictions belong to each
renderer. The standard traQ view displays HTTPS images from its allowed domains.
An image inside a link uses the outer destination, which must pass the link
policy. The image policy determines whether the link contains the image or
its formatted label. A rejected standalone image with a nonempty URL links to
that URL when it passes the link policy. Image links with an empty label use
`[[画像]]` by default. Applications can override the text with `labels.image`.
Fallback labels retain inline formatting and display descendant link and
reference labels as text. Displayed images use plain-text `alt` attributes.
Rejected ordinary links keep their formatted labels.
These rules apply to both direct and reference images. Applications can
supply `images.validate` and `links.validate` independently. Explicit `undefined`
options use the same display defaults as omitted options.

| Option               | Applies to                                                                                         |
| -------------------- | -------------------------------------------------------------------------------------------------- |
| `links.validate`     | Navigation for Markdown links, resolved references and image links, plus message resource analysis |
| `links.attributes`   | Markdown links in both views and fallback image links in the standard view                         |
| `images.domains`     | HTTPS image sources with a hostname in the supplied list                                           |
| `images.validate`    | Custom image source policy in place of the domain list                                             |
| `stamps.validateUrl` | Resolved stamp image sources                                                                       |

Choose either `images.domains` or `images.validate`. References and condensed image
links use the host's navigation behavior. Each prepared message shares URL
decisions by policy function and destination across both views.

The condensed view uses `math.renderCondensed` when supplied. Otherwise it
calls `math.render` with inline display mode, including for block math.

## Styling messages

The profile's `index.css` bundles the plugin styles inside
`@scope (.markdown-body, .markdown-inline-body)`. Import the profile once for
message views. For standalone markup, import the corresponding plugin's
`index.css` instead.

Set these custom properties on a Markdown container or an ancestor.

| Element                                 | Theme properties                                                |
| --------------------------------------- | --------------------------------------------------------------- |
| Links                                   | `--tfm-link-color`                                              |
| Mentions and channel links              | `--tfm-mention-color`, `--tfm-mention-bg`                       |
| Highlighted mentions                    | `--tfm-mention-highlight-color`, `--tfm-mention-highlight-bg`   |
| Code and filename                       | `--tfm-code-bg`, `--tfm-code-filename-bg`                       |
| Table rows                              | `--tfm-table-row-bg`, `--tfm-table-row-alt-bg`                  |
| Table borders                           | `--tfm-table-row-border-color`, `--tfm-table-cell-border-color` |
| Spoilers                                | `--tfm-spoiler-bg`, `--tfm-spoiler-revealed-bg`                 |
| Highlighted text                        | `--tfm-mark-color`, `--tfm-mark-bg`                             |
| Quotes                                  | `--tfm-quote-text-color`, `--tfm-quote-bar-color`               |
| Horizontal rules and level-six headings | `--tfm-hr-color`, `--tfm-h6-color`                              |

The stylesheet shares stamp sizes through `--tfm-stamp-normal-size`,
`--tfm-stamp-small-size`, `--tfm-stamp-large-size`, and
`--tfm-stamp-ex-large-size`. Compact message views use the normal size for large
stamps and their effects. Animation keyframes use the `tfm-stamp-` prefix.

## Editing source

The [traQ editor services](../../editor/traq/README.md) connect a syntax
parser and a mountable renderer to the browser editor. They also provide
line and container analysis for planning text edits and a codec for traQ
references. Install `@traq-flavored-markdown/editor-traq` for these features.
