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

  edit.insert(
    '**' + edit.snapshot.document.projectedText.slice(from, to) + '**'
  )
  edit.setSelection(selection.range(to + 2, from + 2))
})

editor.undo()
mount.dispose()
```

Each editor has one active mount. Dispose the mount to remove the input and
keep the snapshot and history. Use `editor.replaceSource(source)` for one
undoable update. During IME composition, the latest replacement waits until
the browser commits the text. `editor.openDocument({ key, source })` discards
queued replacements and starts a fresh history, even for the same key or
source. Replacements from cancellation handlers expire with the outgoing
document. While detached, replacements update the pending document's source.
The next mount applies the pending update.

If preparation fails, the current draft stays active. If installing the view
fails partway through a document switch, the editor disposes itself and
propagates the error. Create a new editor from the last saved draft in that
case. A change listener runs after the new document is committed.

Save `current.document.key` and `current.document.source` together
in `onChange`. If a callback makes another edit, each listener receives the
latest snapshot as `current` and its last observed snapshot as `previous`.
Subscriptions stay active across mounts. The first change uses the snapshot
at subscription time as `previous`.
`origin` describes the edit that produced `current`.
Call `editor.dispose()` at the end of the draft's lifetime.

## Editing and display

- With `singleLine: true`, each run of CR or LF characters in inserted or
  pasted text becomes a space, even across adjacent text parts. A reference
  ends the run. The initial source, `openDocument` and
  `replaceSource` require a single line and throw `RangeError` immediately
  for multiline input, including while unmounted or composing.
- `snapshot.document.source` is the stored string. `projectedText` counts each reference
  as one U+FFFC code unit. Each reference in the snapshot's `StoredPart`
  array retains its original spelling. Insert, paste and completion accept
  `InsertionPart` values and encode references with the receiving codec.
- If scanning is deferred, `snapshot.document.deferredReferences.cause`
  records the original reason until recognition succeeds.
- Use half-open UTF-16 positions in `projectedText` for editing and selection.
  `selection.range(anchor, head)` preserves direction. `selection.cursor(at)`
  creates a collapsed selection.
- `document.toStoredRange(selection)` returns the corresponding `StoredRange`.
  `document.toProjectedRange(stored)` returns a `ProjectedRange`. Both return
  `undefined` for invalid boundaries, including offsets inside surrogate pairs.
  A position inside the stored spelling of a reference also has no projection.
  In `😀 [[task:17]]`, the stored range `[3, 14)` projects to `[3, 4)`.
- Each draft operation updates `edit.snapshot` immediately. Use
  `editor.edit(callback)` for synchronous changes and
  `await editor.editAsync(callback)` when the callback may return a promise.
  They return `boolean` and `Promise<boolean>` respectively. Pass
  `edit.signal` into cancellable work. A stale document or selection aborts
  the signal and yields `false`. Callback failures propagate. Edits, Undo and
  Redo require a mounted, editable input.
- Subscribe with `editor.onChange(({ previous, current, origin }) => …)`.
  Compare the documents to distinguish cursor movement from text changes.
- Add Markdown services via `createEditorConfig({ markdown, references })`.
  The [traQ adapter](../traq/README.md) provides both.
  Use `modes.source` or `modes.inline` to switch the presentation.
  `editor.analysis.status` is `unavailable`, `pending`, `ready` or `failed`.
  A failed result offers `retry()` for the current document.
- `editor.onError(({ operation, documentKey, cause }) => …)` subscribes to
  failures in analysis, previews, suggestions, clipboard operations and
  replacements deferred during composition (`replaceSource`). Call the returned
  function to unsubscribe. Synchronous edits and document changes surface
  exceptions to the caller.

## Undo and Redo

Each `edit` or `editAsync` that changes the document forms one Undo step, including
reference normalization. Moving only the selection preserves the Redo stack,
even when intermediate draft operations changed the text.

Typing before and after an explicit command stays separate from that command.
This applies to suggestion confirmation, cut, paste, external replacements,
list shortcuts and reopening or deleting a reference. Undo restores the
selection from before the command, including its direction.

## Input extensions

Use `createSuggestions` to define a query that returns a replacement range
and candidate parts.
The query receives projected text, the current selection and an abort signal.
Set `duringComposition` to a boolean or predicate. Selecting a candidate while
composing waits for confirmation and rechecks the active query.
`editor.suggestions` exposes the menu and a subscription for custom UI.
Use `next()`, `previous()` or `activate(index)` to move the highlight,
`confirm()` to insert the active option and `close()` to dismiss the list.
For a click handler, use `menu.confirm(index)` so a stale menu cannot insert
an item from a newer query.

Up and Down cycle through candidates, as do Shift+Tab and Tab. Enter confirms
the selection and Escape closes the menu. Replace the menu bindings with
`suggestions.keymap`. Unhandled keys reach the editor's `keymap`.
Use `onConfirm` to group the replacement and any follow-up edits into one
Undo step.

```ts
import { createKeymap, createSuggestions } from '@traq-flavored-markdown/editor'

const suggestions = createSuggestions({
  query({ selection }) {
    return {
      range: selection,
      items: [{ label: 'Hello', parts: [{ type: 'text', text: 'Hello' }] }]
    }
  },
  keymap: createKeymap({
    Tab: (_event, editor) => editor.suggestions.confirm(),
    Escape: (_event, editor) => editor.suggestions.close()
  }),
  onConfirm({ edit, range, item }) {
    edit.replace(range, item.parts)
    edit.insert(' ')
  }
})
```

`createClipboard` accepts separate `copy`, `paste` and `files` callbacks.
Read custom clipboard data during the event and validate it before returning
reference parts. An asynchronous paste tracks the target range through
unrelated typing. Multiple pastes at the same caret retain request order.
An empty result preserves selected text. Handle attachments using the draft
that was active at the start of the paste.

Import `style.css` for the complete editor, or `base.css` for required input
and caret behavior with your own theme. `theme.css` contains optional visual
styles. The input exposes `data-tfm-editor`, `data-tfm-mode` and `data-tfm-empty`.
