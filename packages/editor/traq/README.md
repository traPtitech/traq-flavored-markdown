# traQ Markdown editor services

`@traq-flavored-markdown/editor-traq` connects the traQ Markdown profile to
`@traq-flavored-markdown/editor-core`. The host supplies a parser and a
renderer, and manages their lifetimes.

## Editing source

Use `ast.withSyntax()` to get an immutable `SyntaxDocument` with the original
marker spans and the content ranges of each node.

```ts
import { analyzeForEditing } from '@traq-flavored-markdown/editor-traq'
import { ast, createRuntime, v1 } from '@traq-flavored-markdown/traq'
import { createHtmlRenderer } from '@traq-flavored-markdown/traq/renderer'

using runtime = await createRuntime()
using grammar = runtime.compile(v1)
using syntaxParser = grammar.withOutput(ast.withSyntax())
const parsed = syntaxParser.parse('> **hello**')
const editing = analyzeForEditing(parsed)
const renderer = createHtmlRenderer()
const entry = editing.nodes.find(
  entry => entry.node.kind === 'commonmark.strong'
)!
const html = renderer.render(parsed, { roots: [entry.node] })
```

The same document can be passed to renderers and extractors. Access the
original byte spans through `parsed.syntaxFor(node)` and
`parsed.detachedMarkers`.

`analyzeForEditing` reuses the captured facts and returns `nodes`, `lines`, and
`detached` definition markers. All editing ranges use half-open UTF-16
`{ from, to }` coordinates into the original input string. Nodes retain their
original AST identity and envelope range for subtree rendering, plus separate
content and marker ranges. A single marker or body can span separate
ranges across container prefixes. Line contexts expose quote/list ancestry, actual prefixes, continuation
strings, list marker spelling, missing indentation, and block-literal status.
Prefix text preserves whole authored tabs and expresses partial tabs as spaces.
Repeated analysis of the same parsed snapshot reuses the result.

`describeSource(editing)` describes source regions for styles, links, literals,
headings, tables, line containers, and inline previews such as images and stamps.
Each region retains its `node`, an envelope `range`, and separate `content`
and `markers` range arrays. A block's display range excludes its final line
ending and any prefix from the next line. The full AST span remains available
in `editing.nodes`. A stamp opens for editing when the caret moves inward
from a boundary. Backspace at its end deletes the closing character.

### Configure the browser editor

Pass a syntax parser and a renderer with a DOM serializer to the editor.
Keep the parser and renderer alive for as long as the editor uses them.

```ts
import {
  createEditor,
  createEditorConfig
} from '@traq-flavored-markdown/editor'
import {
  createMarkdownServices,
  createTraqReferences,
  definePreviewPlugin,
  preview
} from '@traq-flavored-markdown/editor-traq'
import '@traq-flavored-markdown/editor/style.css'
import { dom } from '@traq-flavored-markdown/traq/adapters'
import { definitions } from '@traq-flavored-markdown/traq/nodes'
import { createMessageRenderers } from '@traq-flavored-markdown/traq/renderer'

const renderers = createMessageRenderers({ serialize: dom() })
const customPreview = definePreviewPlugin(handlers => {
  handlers.replace(
    definitions.Strong,
    preview.mark({ className: 'important', revealWhenActive: true })
  )
  handlers.replace(definitions.Image, preview.source())
  handlers.replace(definitions.Heading, preview.block())
})

const markdown = createMarkdownServices({
  parser: syntaxParser,
  renderer: renderers.standard,
  plugins: [customPreview]
})

const references = createTraqReferences({ parser: syntaxParser })
const config = createEditorConfig({ markdown, references })
const editor = createEditor({ config, document: { source: '**hello**' } })
const mount = editor.mount(document.querySelector<HTMLElement>('#input')!)
```

Pass a fixed preview to validate and capture it during plugin setup. To choose
a preview from the node payload, pass a synchronous function instead. The
editor validates its result when analyzing that node and takes all source
ranges from the parser.

Services apply plugins in array order. The last replacement for a node kind
wins. The example adds
`markdown-input-important` to strong text and `markdown-input-active` when
the selection enters it. Images keep their source notation. Headings use
the block renderer until the user edits them. Use `preview.inline()` for
inline nodes. The renderer receives the parsed document and the node as
its root. The serializer must produce a value with a `mount` method.

Reuse the configuration across editors. Dispose each mount and editor
before disposing the shared parser, grammar and runtime.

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
import { analyzeForEditing } from '@traq-flavored-markdown/editor-traq'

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

`SourceText.utf16Offset(byteOffset)` and `byteOffset(utf16Offset)` convert
offsets in the exact text sent to the parser. In a browser editor, the
parser sees `document.projectedText`, where each reference occupies one
U+FFFC character. Use `document.toStoredRange(range)` to locate the same
text in the saved source and `document.toProjectedRange(range)` to map
a stored range back into the editor.
