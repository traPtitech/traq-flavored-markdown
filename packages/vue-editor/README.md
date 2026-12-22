# Vue Markdown editor

`@traq-flavored-markdown/vue-editor` provides a Vue 3 `MarkdownEditor` with
source-preserving Markdown previews, inline references, completion, composition
handling and Undo. Bind `v-model` to the string you want to store.

```vue
<script setup lang="ts">
import {
  MarkdownEditor,
  type MarkdownEditorHandle,
  type MarkdownServices,
  createEditorConfig
} from '@traq-flavored-markdown/vue-editor'
import '@traq-flavored-markdown/vue-editor/index.css'
import { ref, useTemplateRef } from 'vue'

const props = defineProps<{ markdown: MarkdownServices }>()
const source = ref('')
const editor = useTemplateRef<MarkdownEditorHandle>('editor')

const config = createEditorConfig({
  markdown: props.markdown,
  suggestions: {
    query({ text, selection }) {
      const end = selection.from
      if (end !== selection.to || !text.slice(0, end).endsWith('/hi')) return

      return {
        range: { from: end - 3, to: end },
        items: [
          { label: 'Greeting', parts: [{ type: 'text', text: 'Hello! ' }] }
        ]
      }
    }
  }
})
</script>

<template>
  <MarkdownEditor ref="editor" v-model="source" :config="config" />
  <button @click="editor?.insertText('Thank you!')">Insert thanks</button>
</template>
```

All configuration fields are optional. Use `<MarkdownEditor v-model="source" />`
for plain text. A mounted editor keeps its configuration and `singleLine` setting.
Remount to change these services. The `markdown` prop toggles previews and
Markdown key handling when services are available. Single-line editors replace
inserted line breaks with spaces.

## Markdown services

The host creates the parser and renderer. For the traQ profile, initialize them
before mounting editors.

```ts
import { ast, createRuntime, v1 } from '@traq-flavored-markdown/traq'
import { dom } from '@traq-flavored-markdown/traq/adapters'
import { createMarkdownServices } from '@traq-flavored-markdown/traq/editor'
import { createMessageView } from '@traq-flavored-markdown/traq/renderer'

const runtime = await createRuntime()
const grammar = runtime.compile(v1)
const parser = grammar.withOutput(ast.withSyntax())
const view = createMessageView({ origin: location.origin, serialize: dom() })
const markdown = createMarkdownServices({ parser, renderer: view.renderer })
```

Pass `markdown` to one or more editors and call `runtime.dispose()` after all
consumers unmount. Share `view.renderer` with message display, or use
`createHtmlRenderer({ serialize: dom() })` for a standalone editor.
Pass the application's Trusted Types policy to `dom({ policy })` when required.

For custom profiles, `analyze(text)` returns the SDK's `SourceAnalysis`.
`render(document, node)` returns a preview with `mount(host)`. Each mount
returns a handle whose `dispose()` runs when its widget is removed. Provide
the same `key` across renders only when both the markup and mounted behavior
can be reused.

A `rendered-inline` region replaces its source with a preview. Opening the
outer source reveals nested previews. By default, an arrow key reveals the
source on arrival and Backspace reveals it before deletion. Set
`editing.revealOnArrow` to `'from-boundary'` or `editing.deleteBackward` to
`'delete-grapheme'` on individual regions to change those choices.

Analysis failures emit `error` once per document revision. Typing and ordinary
line breaks continue while previews and analysis-dependent normalization wait
for a successful parse. When a single preview fails, its source stays editable.
Call `refreshMarkdown()` to retry or to pick up changes in external render data.

## References and coordinates

`createEditorConfig<R>({ references })` accepts any immutable reference payload.
A codec's `parse` and `serialize` convert the stored string to and from
`InputPart<R>[]`. Keep a reference's `originalSource` when preserving its exact
spelling. The editor compares references by this spelling or, for a new
reference, by the result of serializing that part alone. The display and
default clipboard text come from `label(reference)`.
Backspace reopens the reference as `editText(reference)`, defaulting to its
label. The optional `normalize(parts, analysis)` returns `{ index, text }[]`
to turn references into literal text or delete them with an empty string.
Each index must point to a different reference. The editor runs normalization
on load and after edits, including when previews are disabled. Keep `parse`
independent of Markdown analysis so it can load drafts of any length.

The exposed `MarkdownEditorHandle<R>` uses half-open UTF-16 ranges in **projected
text**. Every reference occupies one unit (`U+FFFC`). In the task example the
stored value `😀 [[task:17]]` projects to `😀 \uFFFC`, with the atom at
`{ from: 3, to: 4 }`. Invalid ranges and positions inside surrogate pairs raise
`RangeError`.

- `getSnapshot()` returns the serialized `value`, projected `text` and
  `selection` at the time of the call.
- `getSelection()` and `setSelection(range)` read and update the projected range.
- `insertText(text, options?)` and `insertParts(parts, options?)` replace
  `options.range` or the current selection. Supply `focus: false` to preserve focus.
- `insertLineBreak({ continueItem: true })` continues a list item.
- `element` and `focus('end')` support focus management.

A new `documentKey` resets Undo history. Keeping the same key lets external edits
participate in Undo. The component accepts `readonly`, `placeholder`, `labelledBy`,
`dir` and `role` props. It emits `keydown`, `keyup`, `beforeInput`, `focus`,
`blur`, `layoutChange` and `error`. Use the separate `/prosemirror` entry for
`getEditor(handle)`, `editorTextBetween`, `analyzeEditorProbe` and `editInput`.
ProseMirror paragraph positions start at one.

## Completion and clipboard

`suggestions.query({ text, selection, signal })` can return a result immediately
or via a promise. Return `undefined` to close the list. A result supplies the
projected replacement `range` and `items`, each with a `label` and insertion
`parts`. Pass `signal` to external requests. The editor cancels stale requests
on text or selection changes, IME start, blur, Escape, document switches,
read-only mode and unmount. It verifies the request again on confirmation.

Arrow keys cycle through the list. Enter or Tab accepts the active option.
Customize the list using the `suggestions` slot. Use `popupId` for the listbox,
`optionId(index)` for each option and `activeIndex` for `aria-selected`. Render
`items` and call the slot's `select(index)` to insert an option.
[The task example](examples/tasks/App.vue) demonstrates the slot, preservation
of reference spelling and literal handling inside code and math.

By default, copying writes display text and pasting reads plain text. The
optional `clipboard` settings supply structured `read` and `write`, a
`fromText(text, before, after)` converter, or `preparePaste(event, signal)`.
A paste plan can be `{ type: 'handled' }` or `{ type: 'text', text }`, where
`text` can be a promise. A pending paste tracks its original target across
unrelated edits and cursor moves. Edits inside the target, document switches,
read-only mode or unmount cancel the paste. Asynchronous failures emit `error`.
Pastes at one caret appear in request order before subsequent typing. A new
paste over the same nonempty selection supersedes a pending replacement.
Undo cancels the latest pending paste once later edits have been undone.

## Development

Build the workspace with `bun run build`. Run the task example with
`bun run --cwd packages/vue-editor dev` and open `http://127.0.0.1:4180`.
Run `bun run test:vue` for the model and component tests, and
`bun run test:vue:browser` for the browser suite. The harness uses port 4181.

Import `@traq-flavored-markdown/vue-editor/index.css` and set the
`--tfm-editor-*` custom properties listed in [style.css](typescript/src/style.css).
