# Markdown editing primitives

`@traq-flavored-markdown/editor-core` provides source analysis, text edit plans
and the reference and preview contracts used by browser editors. These modules
can also run in a worker or on the server.

## Project stored text

Use `createTextProjection(parts)` with the exact `originalSource` of each
reference. The projection exposes the stored `source` and the editable
`projectedText`, where each reference occupies one UTF-16 code unit.
`toProjectedRange` and `toStoredRange` convert between their boundaries.
A range that splits a surrogate pair or a stored reference returns `undefined`.

## Plan an edit

Use a parser with `ast.withSyntax()` when an operation needs Markdown context.
The [traQ adapter](../traq) supplies the container, list and literal rules.

```ts
import { planLineBreak } from '@traq-flavored-markdown/editor-core'
import { analyzeForEditing } from '@traq-flavored-markdown/editor-traq'
import { ast, createRuntime, v1 } from '@traq-flavored-markdown/traq'

using runtime = await createRuntime()
using grammar = runtime.compile(v1)
using parser = grammar.withOutput(ast.withSyntax())

const source = '> 12. item'
const plan = planLineBreak(
  source,
  { from: source.length, to: source.length },
  {
    analyze: text => analyzeForEditing(parser.parse(text))
  }
)

let next = source

for (const { from, to, text } of [...plan.changes].reverse()) {
  next = next.slice(0, from) + text + next.slice(to)
}
```

Apply changes from the end of the original string. The plan's selection
addresses the resulting string. All ranges are half-open UTF-16 intervals.
`planIndent` and `planLineBreak` handle source line endings and reject positions
inside surrogate pairs.

## Connect a profile

`createEditingAnalyzer` interprets the syntax facts of a parsed document. Supply
the roles of quote, list and literal nodes, the quote prefix and a function
for continuing or nesting list markers. The result retains AST nodes, disjoint
marker and content ranges, and the prefixes of each line. `EditorNode.range`
covers the AST span. `EditorNode.display` provides the range, content and
markers for decorations, ending before the line break and the next line's
container prefixes.

`MarkdownServices<Host>` combines analysis and a renderer that mounts an inline
preview into a host. A browser editor supplies an `HTMLElement` as the host.

`ReferenceCodec.scan` yields ordered, disjoint, nonempty ranges in the stored
source. `encode` produces the spelling for a new reference. In the editing
string, `partsToProjectedText` represents each reference with one U+FFFC code
unit. `partsToDisplayText` uses the supplied label for display and copying.
