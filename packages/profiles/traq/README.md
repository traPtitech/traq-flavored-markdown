# traQ Markdown profile

Rust, TypeScript, Go and Kotlin share one [v1 recipe](recipes/v1.json).
It starts from [CommonMark](../commonmark/recipes/commonmark.json), removes HTML
and selects extensions and traQ plugins under the named rule order `traq/v1`.
For example, `traq/spoiler` uses the `bang` variant for `!!hidden!!`.

Run `bun run generate` after editing the selection.
The generator applies `without` and `with` once for all four languages. To change
a delimiter in a later version, derive that version from the previous selection
and specify the new variant in `with`. Omitted variants keep their inherited value.

Cargo builds the [v1 rule order](recipes/order-v1.json) on top of the
[standard extensions](../commonmark/recipes/order-extensions.json).
Each entry places rules before a named rule in the same phase or appends
them at the end. Use `"move": true` to reposition inherited rules. The parser
filters this order to the selected plugins and their required providers.

## Select syntax

The SDKs expose immutable grammar values that can be prepared before
opening a runtime. Start with v1 or select a subset under the same rule
order. The [SDK guide](../../sdk/README.md#customize-a-grammar) covers
variant selection and how to choose a different order.

| Language                                                                    | Start with v1 | Select CommonMark core and math                                               |
| --------------------------------------------------------------------------- | ------------- | ----------------------------------------------------------------------------- |
| [TypeScript](../../../examples/traq/typescript/03_grammar.ts)               | `v1`          | `grammarOf(commonmark.core, extensions.math)`                                 |
| [Go](../../../examples/traq/go/03_grammar/main.go)                          | `tfm.V1()`    | `grammar, err := tfm.GrammarOf(commonmark.SyntaxCore, extensions.SyntaxMath)` |
| [Kotlin](../../../examples/traq/kotlin/src/commonMain/kotlin/03_grammar.kt) | `v1`          | `grammarOf(CORE, MATH)`                                                       |

CommonMark core supplies text, blank lines and paragraphs. Select additional
features such as `commonmark/heading` or `commonmark/emphasis` individually.
Selecting either `commonmark/link` or `commonmark/image` includes their shared
reference definitions automatically. The separate `traq/references` plugin
parses traQ's JSON references.

In [Rust](../../../examples/traq/rust/03_grammar.rs), `v1::parser()` uses the
compiled profile. Use `v1::builder()` to customize its plugins or
`GrammarBuilder::new()` to assemble your own rule set. The Rust profile
also supplies the TLD policy for link recognition.

## Use the document schema

TypeScript exports `v1` and `grammarOf` from both
`@traq-flavored-markdown/profile-traq` and `@traq-flavored-markdown/traq`.
The profile's `/nodes` entry point supplies the bundled document schema.
Applications can also compose node definitions from individual plugins
and pass their own schema to the SDK.

In Go, `traqprofile.RuntimeOptions()` supplies the bundled payload factory.
The Wasm module's `sourceText` metadata tells the TypeScript and Go SDKs
which field can borrow text from the original source.

In Kotlin Multiplatform, `jp.traq.markdown:profile-traq` exports `schema`,
`v1` and `grammarOf` in `jp.traq.markdown.profile.traq`. The schema combines
`plugin-commonmark`, `plugin-extensions` and `plugin-traq` for building and
validating documents without a native parser. Each plugin owns its payload
types, schema and typed `Syntax` constants.

## Render a message

```ts
import { combine, createRuntime, v1 } from '@traq-flavored-markdown/traq'
import '@traq-flavored-markdown/traq/index.css'
import { definitions } from '@traq-flavored-markdown/traq/nodes'
import { createMessageView, html } from '@traq-flavored-markdown/traq/renderer'

using runtime = await createRuntime()
using grammar = runtime.compile(v1)
const view = createMessageView({
  origin: 'https://q.example.test',
  configure({ standard, condensed }) {
    for (const handlers of [standard, condensed]) {
      handlers.attributes(definitions.Link, { class: 'message-link' })
    }

    standard.wrap(definitions.Strong, (_node, _ctx, next) =>
      html.element('span', { class: 'important' }, next())
    )
    condensed.replace(definitions.Strong, (_node, ctx) => ctx.renderChildren())
  }
})

using parser = grammar.withOutput(
  combine({
    body: view.standard,
    preview: view.condensed.withOptions({ omitTrailingLinks: [] }),
    links: view.resourceLinks,
    endsWithLink: view.endsWithStandaloneLink
  })
)
const message = parser.parse('**hello**')
```

The [renderer example](../../../examples/traq/typescript/02_render.ts) selects
several outputs from one view. Each parse checks the link policy once per URL
and shares the decision across those outputs. A later parse checks again.

Both views omit consecutive file and message links at the end of a message
when each link occupies its own line. Explicit Markdown links and links that
share a line with text stay in the body. Set `omitTrailingLinks: []` to keep all
links. The resource list includes omitted links and preserves repeated
occurrences in source order. It skips images, spoilers and code.

For an existing document, call `const prepared = view.prepare(document)`.
Use `prepared.renderStandard()`, `prepared.renderCondensed({ omitTrailingLinks: [] })`,
`prepared.resourceLinks` and `prepared.endsWithStandaloneLink`. To render
the full document or a subtree, use `view.renderer.render(document, { roots: [node] })`.
Both `view.renderer` and `createHtmlRenderer()` also work as parser outputs.
For attachments, citations and references, use `runtime.createMessageExtractor({ origin })`.

### Customize HTML

`createHtmlRenderer({ configure(handlers) { … } })` configures a single renderer.
`createMessageView` passes two independent registries to `configure`. The built-in
handlers are ready when the callback starts. Apply shared changes first, then
specialize each view. Each registration uses a node definition to infer its payload.

- `handlers.add` registers a new definition. Extend the document schema with the same definition.
- `handlers.replace` supplies a new implementation for an existing node kind.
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

A highlighter supplies `{ content, language?, caption?, preClass? }` or
`undefined`. The code block handler builds the surrounding `pre` and `code`
elements. Use `handlers.replace(definitions.CodeBlock, …)` for a custom structure.

### DOM and Trusted Types

```ts
import { dom } from '@traq-flavored-markdown/traq/adapters'
import { createMessageView } from '@traq-flavored-markdown/traq/renderer'

function renderMessages<T>(
  origin: string,
  policy: { createHTML(markup: string): T }
) {
  const serialize = dom({ policy }).onMount(host => {
    const onClick = () => console.log('Message clicked')
    host.addEventListener('click', onClick)
    return () => host.removeEventListener('click', onClick)
  })

  return createMessageView({ origin, serialize })
}
```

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
  createPresentationAdapters,
  dom
} from '@traq-flavored-markdown/traq/adapters'
import { createMessageView } from '@traq-flavored-markdown/traq/renderer'

const withAdapters = createPresentationAdapters({
  createHighlighter,
  createMathRenderer
})

function createRichMessages<T>(
  origin: string,
  policy: { createHTML(markup: string): T }
) {
  return createMessageView(withAdapters({ origin, serialize: dom({ policy }) }))
}
```

For server-rendered KaTeX markup, set `mathOutput: 'html'` in
`createPresentationAdapters` and use a string or policy serializer. This mode
emits KaTeX inline styles. Tables and stamps use external CSS, with SVG fill
for color stamps.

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

An output selected with `ast.withSyntax()` returns an immutable
`SyntaxDocument` containing parser-owned source facts:

```ts
import { analyzeForEditing } from '@traq-flavored-markdown/profile-traq/editor'
import { createHtmlRenderer } from '@traq-flavored-markdown/profile-traq/renderer'

using syntaxParser = grammar.withOutput(ast.withSyntax())
const parsed = syntaxParser.parse('> **hello**')
const editing = analyzeForEditing(parsed)
const renderer = createHtmlRenderer()
const entry = editing.nodes.find(
  entry => entry.node.kind === 'commonmark.strong'
)!
const html = renderer.render(parsed, { roots: [entry.node] })
```

The document can be passed to renderers and extractors directly. Original-byte
facts are available through `parsed.syntaxFor(node)` and `parsed.detachedMarkers`;
foreign nodes are rejected. Facts and the accompanying AST are immutable owned
snapshots. The native Rust parser exposes the same path as `parse_with_syntax`
and `parse_inline_with_syntax`. Ordinary parsing skips syntax capture.

`analyzeForEditing` reuses the captured facts and returns `nodes`, `lines`, and
`detached` definition markers. All editing ranges use half-open UTF-16
`{ from, to }` coordinates into the original input string. Nodes retain their
original AST identity and envelope range for subtree rendering, plus separate
content and marker ranges. A content or marker may have multiple ranges across removed container
prefixes. Line contexts expose quote/list ancestry, actual prefixes, continuation
strings, list marker spelling, missing indentation, and block-literal status.
Prefix text preserves whole authored tabs and expresses partial tabs as spaces.
The browser editor owns selection, DOM decorations and IME handling.
Repeated analysis of the same parsed snapshot reuses the result.

`describeSource(editing)` describes source regions for styles, links, literals,
headings, tables, line containers, and inline previews such as images and stamps.
Each region retains its `node`, an envelope `range`, and separate `content`
and `markers` range arrays. In particular, multiline content across quote/list prefixes remains
disjoint. This view omits a block's final line ending from its display envelope;
the original facts remain available in `editing.nodes`. The stamp preview carries
an editing policy that reveals source on a move from the boundary and deletes its
closing character immediately on Backspace. The consuming editor chooses the DOM
and styling. Hosts can describe custom node kinds using `editing.nodes`.

### Configure the browser editor

Pass a syntax parser and a renderer with a DOM serializer to the editor.
Keep the parser and renderer alive for as long as the editor uses them.

```ts
import {
  createEditor,
  createEditorConfig
} from '@traq-flavored-markdown/editor'
import '@traq-flavored-markdown/editor/style.css'
import { dom } from '@traq-flavored-markdown/traq/adapters'
import {
  createMarkdownServices,
  createTraqReferences,
  preview
} from '@traq-flavored-markdown/traq/editor'
import { definitions } from '@traq-flavored-markdown/traq/nodes'
import { createMessageView } from '@traq-flavored-markdown/traq/renderer'

const view = createMessageView({
  origin: 'https://q.example.test',
  serialize: dom()
})

const markdown = createMarkdownServices({
  parser: syntaxParser,
  renderer: view.renderer,
  configure(handlers) {
    handlers.replace(definitions.Strong, () => preview.mark('important'))
    handlers.replace(definitions.Image, () => preview.source())
  }
})

const references = createTraqReferences({ parser: syntaxParser })
const config = createEditorConfig({ markdown, references })
const editor = createEditor({ config, document: { source: '**hello**' } })
```

Each configuration owns its preview handlers. The example applies
`markdown-input-important` to strong text and leaves image syntax visible.
Use `preview.inline()` to mount the renderer's output for an inline node.
The renderer receives the parsed document and the node as its root.

`createTraqReferences` accepts either an AST parser or a syntax parser. When
loading source containing `!{`, it parses the message once to locate user,
group and channel references. The editor keeps their original spelling.
Supply `label(reference)` to look up a current display name for rendering
and copying. Editing a reference or enclosing it in code or math restores
the authored label.

If the parser reaches a resource limit, `references.codec.scan(source)`
returns `{ deferred: true, cause }` with the original `MarkdownError`.
The editor keeps the source editable as text and retries after edits. When
the full message fits within the limit, references reappear in the same
Undo step as the edit. Other parser errors propagate to the caller.

### Plan text edits

Line breaks and indentation can be planned without an editor framework.

```ts
import { planIndent, planLineBreak } from '@traq-flavored-markdown/editor-core'
import { analyzeForEditing } from '@traq-flavored-markdown/profile-traq/editor'

const source = '> 12. item'
const selection = { from: source.length, to: source.length }
const plan = planLineBreak(source, selection, {
  analyze: text => analyzeForEditing(syntaxParser.parse(text))
})
// plan inserts "\n> 13. " and places the selection after that prefix.
// continueItem: true keeps the current list item (a soft line break).
const indentation = planIndent(source, { from: 0, to: source.length })
```

Each immutable plan contains ordered, disjoint `changes` in the **original**
UTF-16 source and a `selection` in the **resulting** source. Apply changes from
last to first, or map their positions through the editor's transactions. A list
break may also return `completion`, including resulting prefix coordinates and
continuation/child spellings for editor-specific follow-up keys. CRLF/CR line
endings are preserved. Invalid ranges, including surrogate-pair interiors, throw
`RangeError`. Reference atoms, selection direction, Undo boundaries, composition,
and DOM updates belong to the integrating editor.

`SourceText.utf16Offset(byteOffset)` and `byteOffset(utf16Offset)` provide cached
coordinate conversion; invalid UTF-8 boundaries and positions inside surrogate
pairs are rejected. CRLF, NUL, and BOM remain in the original string. If an editor
projects reference chips to `U+FFFC`, parse that projected string for editing;
mapping chips to serialized message JSON remains an editor concern.
