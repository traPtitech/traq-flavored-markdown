# Browser Markdown editor

`@traq-flavored-markdown/editor` manages a draft, its selection and its Undo
history independently of the UI framework. For Vue components see
[`@traq-flavored-markdown/editor-vue`](../vue/README.md).

```ts
import { createEditor, selection } from '@traq-flavored-markdown/editor'
import '@traq-flavored-markdown/editor/style.css'

const editor = createEditor({ document: { key: 'draft', source: 'cat' } })
const mount = editor.mount(document.querySelector<HTMLElement>('#input')!)

editor.setSelection(selection.range(3, 0))
editor.edit(edit => {
  const { from, to } = edit.snapshot.selection

  edit.insert('**' + edit.snapshot.document.text.slice(from, to) + '**')
  edit.setSelection(selection.range(to + 2, from + 2))
})

editor.undo()
mount.dispose()
```

Each editor has one active mount. Dispose the mount to remove the input and
keep the snapshot and history. Use `editor.replaceSource(source)` for one
undoable update. Use `editor.openDocument({ key, source })` to start a fresh
history, even for the same key or source. The next mount applies pending
updates. Save `current.document.key` and `current.document.source` together
in `onChange`.
Call `editor.dispose()` at the end of the draft's lifetime.

## Editing and display

- `snapshot.document.source` is the stored string. `text` counts each reference
  as one U+FFFC code unit. `parts` retains the text and reference values.
- If scanning is deferred, `snapshot.document.deferredReferences.cause`
  records the original reason until recognition succeeds.
- Use half-open UTF-16 positions in `text` for editing and selection.
  `selection.range(anchor, head)` preserves direction. `selection.cursor(at)`
  creates a collapsed selection.
- Each draft operation updates `edit.snapshot` immediately. A single successful
  `edit` commits one transaction. Await asynchronous edits and pass
  `edit.signal` into cancellable work. A stale document or selection aborts
  the signal and yields `false`. Callback failures propagate. Edits, Undo and
  Redo require a mounted, editable input.
- Subscribe with `editor.onChange(({ previous, current, origin }) => …)`.
  Compare the documents to distinguish cursor movement from text changes.
- Add Markdown services via `createEditorConfig({ markdown, references })`.
  The [traQ profile](../../profiles/traq/README.md#editing-source) provides both.
  Use `modes.source` or `modes.inline` to switch the presentation.
  `editor.analysis.status` is `unavailable`, `pending`, `ready` or `failed`.
  A failed result offers `retry()` for the current document.

## Input extensions

Use `createSuggestions` to return a replacement range and candidate parts.
The query receives projected text, the current selection and an abort signal.
Set `duringComposition` to a boolean or predicate. Selecting a candidate while
composing waits for confirmation and rechecks the active query.
`suggestionsOf(editor)` exposes the menu and a subscription for custom UI.
`createKeymap` maps key names such as `Ctrl+Enter` to actions. The active
suggestion menu gets the first chance to handle unmodified Enter.

`createClipboard` accepts separate `copy`, `paste` and `files` callbacks.
Read custom clipboard data during the event and validate it before returning
reference parts. An asynchronous paste tracks the target range through
unrelated typing. Multiple pastes at the same caret retain request order.
An empty result preserves selected text. Handle attachments using the draft
that was active at the start of the paste.

Import `style.css` for the complete editor, or `base.css` for required input
and caret behavior with your own theme. `theme.css` contains optional visual
styles. The input exposes `data-tfm-editor`, `data-tfm-mode` and `data-tfm-empty`.
