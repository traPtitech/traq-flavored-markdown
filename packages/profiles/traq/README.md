# traQ Markdown profile

Rust, TypeScript, Go and Kotlin share one [v1 recipe](recipes/v1.json).
It starts from [CommonMark](../commonmark/recipes/commonmark.json), removes HTML
and selects extensions and traQ plugins under the named rule order `traq/v1`.
For example, `traq/spoiler` uses the `bang` variant for `!!hidden!!`.

Run `bun scripts/generate-bindings.ts profile-traq` after editing the selection.
The generator applies `without` and `with` once for all four languages. To change
a delimiter in a later version, derive that version from the previous selection
and specify the new variant in `with`. Omitted variants keep their inherited value.

Cargo builds the [v1 rule order](recipes/order-v1.json) on top of the
[standard extensions](../commonmark/recipes/order-extensions.json).
Each entry places rules before a named rule in the same phase or appends
them at the end. Use `"move": true` to reposition inherited rules. The parser
filters this order to the selected plugins.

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
import { ast, createRuntime, v1 } from '@traq-flavored-markdown/traq'
import '@traq-flavored-markdown/traq/index.css'
import { definitions } from '@traq-flavored-markdown/traq/nodes'
import { createMessageView } from '@traq-flavored-markdown/traq/renderer'

using runtime = await createRuntime()
using grammar = runtime.compile(v1)
using parser = grammar.withOutput(ast)
const view = createMessageView({
  origin: 'https://q.example.test',
  configure({ standard, condensed }) {
    standard.wrap(
      definitions.Strong,
      (_node, _context, next) => '<span class="important">' + next() + '</span>'
    )
    condensed.replace(definitions.Strong, (_node, context) =>
      context.renderChildren()
    )
  }
})

const message = view.prepare(parser.parse('**hello**'))
const html = message.renderStandard()
const condensed = message.renderCondensed()
const links = message.resourceLinks
const endsWithLink = message.endsWithStandaloneLink
```

For regular HTML, `createHtmlRenderer({ configure(handlers) { … } })` accepts
one set of handlers. `render(document, { roots: [node] })` renders a subtree.
The `add`, `replace` and `wrap` methods accept node definitions and infer payload
types. Register handlers during configuration. Handler results are trusted HTML,
so escape text with `context.escape`. Use `context.document` to inspect the tree.

The message view classifies visible links under the display policy. Both views
omit trailing file and message links when each occupies a line of its own.
Links that share a line with text and explicit Markdown links stay in the body.
Use `message.renderStandard({ omitTrailingLinks: [] })` to show every link.
The resource list preserves every visible occurrence in source order, including
links omitted from the body. For each prepared message the standard view,
condensed view and resource list share the first decision for each URL.
For attachments,
citations and references in the message, use `runtime.createMessageExtractor({ origin })`.
The [renderer example](../../../examples/traq/typescript/02_render.ts) shows direct
calls with a previously parsed document.

## Display policy

The TypeScript `createHtmlRenderer()` renderer applies traQ display policy to CommonMark
nodes: raw HTML is escaped, links use a restricted scheme list (including
`tel`, `sms`, and `geo`), and rejected links display their escaped Markdown
source. The CommonMark plugin's `createSpecHtmlRenderer()` renderer is for specification output
and can emit unsafe HTML; it is not used for message display.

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
The SDK supplies no CSS classes, DOM decorations, selection state, or IME policy.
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

Line breaks and indentation can be planned without an editor framework:

```ts
import { analyzeForEditing } from '@traq-flavored-markdown/profile-traq/editor'
import { planIndent, planLineBreak } from '@traq-flavored-markdown/sdk/editor'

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
