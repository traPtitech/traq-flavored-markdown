# Vue Markdown editor

`@traq-flavored-markdown/editor-vue` provides a Vue 3 `MarkdownEditor` with
source-preserving Markdown previews, inline references, completion, composition
handling and Undo. Bind `v-model` to the string you want to store.

```vue
<script setup lang="ts">
import {
  MarkdownEditor,
  type MarkdownEditorHandle,
  type MarkdownServices,
  createEditorConfig
} from '@traq-flavored-markdown/editor-vue'
import '@traq-flavored-markdown/editor-vue/style.css'
import { ref, useTemplateRef } from 'vue'

const props = defineProps<{ markdown: MarkdownServices }>()
const source = ref('')
const input = useTemplateRef<MarkdownEditorHandle>('input')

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
  <MarkdownEditor ref="input" v-model="source" :config="config" />
  <button @click="input?.editor.insert('Thank you!')">Insert thanks</button>
</template>
```

All configuration fields are optional. Use `<MarkdownEditor v-model="source" />`
for plain text. A mounted editor keeps its configuration and `singleLine` setting.
Remount to change these services. The `mode` prop accepts `modes.inline`
(default) or `modes.source`. Both modes support reference normalization.
Single-line editors replace inserted line breaks with spaces. Supply a
single line for `v-model`. A multiline model value raises a `RangeError`.

## Ownership and lifecycle

With `v-model`, the component owns the editor and exposes `editor` and
`focus()` on its template ref. Set `document-key` to the draft identity.
Changing the key resets history and cancels pending edits, even for identical
source. Keeping or omitting the key makes external changes undoable.
When normalization changes the supplied source, the component emits the
stored value once, including on initial mount.

During IME composition, the component ignores echoes of its own edits and
queues the latest external change to the current draft. It applies that
change as one undoable replacement after composition settles. Switching
`document-key` discards the queued change and detaches the old input.

To retain an editor across component mounts, create it in a longer-lived
Vue scope. Pass it to `<MarkdownEditor :editor="editor" />`, or place the
input and suggestions independently.

```vue
<script setup lang="ts">
import {
  EditorContent,
  SuggestionMenu,
  useMarkdownEditor
} from '@traq-flavored-markdown/editor-vue'
import '@traq-flavored-markdown/editor-vue/style.css'

const editor = useMarkdownEditor({
  document: { source: 'Draft' },
  onChange({ current }) {
    console.log(current.document.source)
  }
})
</script>

<template>
  <EditorContent :editor="editor" placeholder="Write a note" />
  <SuggestionMenu :editor="editor" />
</template>
```

An external editor owns its configuration and source. Use
`editor.replaceSource(source)`, `editor.openDocument({ key, source })`, `setMode(mode)` and
`setReadonly(value)` to update it. Each editor has one active input.
Removing the input detaches its DOM and cancels pending operations. The
snapshot remains available. Editing, Undo and Redo resume on the next mount,
which also applies pending document updates.

`useMarkdownEditor` disposes the editor with its Vue scope. For manual
ownership, use `createEditor(options)` and call `editor.dispose()` when done.
Outside Vue, `editor.mount(host)` returns a handle whose `dispose()` detaches
the input while retaining its history.

Both `MarkdownEditor` and a standalone `EditorContent` emit `error` once per
editor error, including when the host owns the editor. The handler receives
an `EditorErrorEvent` with the failed `operation`, the active `documentKey`
and the original `cause`. Each input releases its subscription when it
detaches. For direct subscriptions, call the function returned by
`editor.onError(listener)` to unsubscribe.

## Markdown services

The host creates the parser and renderer. For the traQ profile, initialize them
before mounting editors.

```ts
import { createMarkdownServices } from '@traq-flavored-markdown/editor-traq'
import { ast, createRuntime, v1 } from '@traq-flavored-markdown/traq'
import { dom } from '@traq-flavored-markdown/traq/adapters'
import { createMessageRenderers } from '@traq-flavored-markdown/traq/renderer'

const runtime = await createRuntime()
const grammar = runtime.compile(v1)
const parser = grammar.withOutput(ast.withSyntax())
const renderers = createMessageRenderers({ serialize: dom() })
const markdown = createMarkdownServices({
  parser,
  renderer: renderers.standard
})
```

Pass `markdown` to one or more editors and call `runtime.dispose()` after all
consumers unmount. Share `renderers.standard` with message display, or use
`createHtmlRenderer({ serialize: dom() })` for a standalone editor.
Pass the application's Trusted Types policy to `dom({ policy })` when required.

For custom profiles, `analyze(text)` returns the editor core's `SourceAnalysis`.
`render(document, node)` returns a preview with `mount(host)`. Each mount
returns a handle whose `dispose()` runs when its widget is removed. Provide
the same `key` across renders only when both the markup and mounted behavior
can be reused.

A `rendered-inline` region replaces its source with a preview. Opening the
outer source reveals nested previews. By default, an arrow key reveals the
source on arrival and Backspace reveals it before deletion. Set
`editing.revealOnArrow` to `'from-boundary'` or `editing.deleteBackward` to
`'delete-grapheme'` on individual regions to change those choices.

`editor.analysis.status` is `unavailable` without services or a mounted input,
`pending` during composition, `ready` with a cached `value`, or `failed`
with an `error`. Reading it requests analysis even in source mode.
After a failure, typing and ordinary line breaks continue. Call `retry()`
on that failure to retry the current document. It returns `false` if the
failure is stale. When a single preview fails, its source stays editable.
Call `editor.refreshMarkdown()` to pick up changes in external render data.

## References and coordinates

`createEditorConfig<R>({ references })` accepts any immutable reference payload.
`references.codec.scan(source)` yields ordered, non-overlapping
`{ from, to, reference }` matches in the stored UTF-16 string. The editor
keeps the exact spelling of each match. `codec.encode(reference)` supplies
the stored spelling and identity for new references.
If a parser limit prevents scanning, the codec can return
`{ deferred: true, cause }`. The editor keeps the original text and retries
reference recognition after edits. Read `editor.snapshot.document.deferredReferences`
to inspect the cause while recognition is pending.

`label(reference)` provides the display name and default clipboard text.
Use the `#reference="{ reference, label }"` slot to customize the inside
of a reference token. Reactive label changes preserve the document and history.
Backspace reopens the reference as `editText(reference)`, defaulting to its
label. The optional `normalize(parts, analysis)` returns `{ index, text }[]`
to turn references into literal text or delete them with an empty string.
Each index must point to a different reference. The editor runs normalization
on load and after edits, including when previews are disabled. Keep `scan`
independent of Markdown analysis so it can load drafts of any length.

Editor commands use half-open UTF-16 ranges in **projected
text**. Every reference occupies one unit (`U+FFFC`). In the task example the
stored value `😀 [[task:17]]` projects to `😀 \uFFFC`, with the atom at
`{ from: 3, to: 4 }`. Invalid ranges and positions inside surrogate pairs raise
`RangeError`.

- `editor.snapshot.document` contains `source`, `projectedText` and `parts`. Read
  `editor.snapshot.selection` for the current `anchor`, `head`, `from` and `to`.
- Use `document.toStoredRange(range)` and `document.toProjectedRange(range)`
  to convert between the two coordinate systems. They return `undefined` for
  invalid boundaries, including an endpoint inside a stored reference.
- `setSelection(selection.cursor(offset))` places the caret.
  `selection.range(anchor, head)` preserves the direction of a selection.
- `insert(value)` replaces the selection with text, a part or an array of parts.
  `replace(range, value)` and `delete(range)` target an explicit range.
- `insertLineBreak({ continueItem: true })` continues a list item.
- `element`, `coordsAt(offset)` and `focus('end')` support layout and focus.
- `edit(callback)` groups synchronous changes into a single Undo step.
  Use `await editAsync(callback)` when the callback may return a promise.
  Pass `edit.signal` to cancel work when the starting snapshot changes.

The component accepts `readonly`, `placeholder`, `labelledBy`,
`dir` and `role` props. It emits `keydown`, `keyup`, `beforeInput`, `focus`,
`blur`, `layoutChange` and `error`. Layout notifications are batched per Vue
tick and delivered only for the current mount.

## Completion and clipboard

`suggestions.query({ text, selection, signal })` can return a result immediately
or via a promise. Return `undefined` to close the list. A result supplies the
projected replacement `range` and `items`, each with a `label` and insertion
`parts`. Pass `signal` to external requests. The editor cancels stale requests
on text or selection changes, IME start, blur, Escape, document switches,
read-only mode and unmount. It verifies the request again on confirmation.

Up and Down cycle through the list, as do Shift+Tab and Tab. Enter accepts
the active option. Escape closes the menu. Use `suggestions.keymap` to
customize these bindings and `suggestions.onConfirm` to control the edit.
Customize the list using the `suggestions` slot. Use `popupId` for the listbox,
`optionId(index)` for each option and `activeIndex` for `aria-selected`. Render
`items` and call the slot's `confirm(index)` to insert an option.
[The task example](examples/tasks/App.vue) demonstrates the slot, preservation
of reference spelling and literal handling inside code and math.

By default, copying writes display text and pasting reads plain text.
`createClipboard({ copy, paste, files })` provides optional hooks.
Read custom clipboard data during the event and validate it before creating
reference parts. Return text or parts synchronously or via a promise.
`undefined` uses the captured plain text. Empty content keeps the selection.
`files` receives attachments and the original snapshot independently.

A pending paste tracks its original target across
unrelated edits and cursor moves. Edits inside the target, document switches,
read-only mode or unmount cancel the paste. Asynchronous failures emit `error`.
Pastes at one caret appear in request order before subsequent typing. A new
paste over the same nonempty selection supersedes a pending replacement.
Undo cancels the latest pending paste once later edits have been undone.

## Development

Build the workspace with `bun run build`. Run the task example with
`bun run --cwd packages/editor/vue dev` and open `http://127.0.0.1:4180`.
Run `bun run --cwd packages/editor/vue test` for component tests and
`bun run --cwd packages/editor/vue test:browser` for the browser suite.
The harness uses port 4181.

Import `@traq-flavored-markdown/editor-vue/style.css` for the combined styles,
or use `base.css` with your own theme. See the `--tfm-editor-*` custom
properties in [theme.css](../engine/typescript/src/theme.css).
