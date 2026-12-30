import { afterEach, expect, it, vi } from 'vitest'

import {
  type CreateEditorOptions,
  type EditorChange,
  type EditorEdit,
  createEditor,
  createKeymap,
  createSuggestions,
  selection
} from '../../src/index.js'
import { markdownServices } from '../helpers/markdown.js'
import {
  type TestReference,
  encodeReference,
  referenceCodec
} from '../helpers/references.js'

const cleanup = new Set<() => void>()
afterEach(() => {
  for (const dispose of cleanup) dispose()
  cleanup.clear()
})

function mounted<R = never>(options: CreateEditorOptions<R> = {}) {
  const editor = createEditor(options)
  const host = document.createElement('div')
  document.body.append(host)
  const mount = editor.mount(host)
  cleanup.add(() => {
    editor.dispose()
    host.remove()
  })
  return { editor, mount, host }
}

it('stages each operation against the current draft and emits a single undoable change', () => {
  const changes: EditorChange[] = []
  const { editor } = mounted({
    document: { source: 'cat' },
    onChange: event => changes.push(event)
  })

  editor.setSelection(selection.range(3, 0))
  const before = editor.snapshot
  expect(before.selection).toEqual({ anchor: 3, head: 0, from: 0, to: 3 })
  changes.length = 0

  let retained!: EditorEdit
  expect(
    editor.edit(edit => {
      retained = edit
      expect(edit.snapshot).toBe(before)
      edit.replace(selection.cursor(0), '**')
      expect(edit.snapshot.document.projectedText).toBe('**cat')
      edit.replace(
        selection.cursor(edit.snapshot.document.projectedText.length),
        '**'
      )
      edit.setSelection(selection.range(5, 2))
      expect(editor.snapshot).toBe(before)
    })
  ).toBe(true)

  expect(editor.snapshot.document.source).toBe('**cat**')
  expect(editor.snapshot.selection).toEqual(selection.range(5, 2))
  expect(changes).toEqual([
    { previous: before, current: editor.snapshot, origin: 'edit' }
  ])
  expect(() => retained.insert('x')).toThrow(/finished/)
  expect(editor.undo()).toBe(true)
  expect(editor.snapshot.document.source).toBe('cat')
  expect(editor.snapshot.selection).toEqual(before.selection)
  expect(editor.undo()).toBe(false)
  expect(editor.redo()).toBe(true)
  expect(changes.at(-1)?.origin).toBe('history')
  expect(editor.snapshot.document.source).toBe('**cat**')
})

it('preserves the immutable document across caret moves and protects surrogate pairs', () => {
  const { editor } = mounted({ document: { source: 'a😀b' } })
  const initial = editor.snapshot
  expect(Object.isFrozen(initial)).toBe(true)
  expect(Object.isFrozen(initial.document.parts[0])).toBe(true)
  editor.setSelection(selection.cursor(3))
  expect(initial.document).toBe(editor.snapshot.document)
  expect(() => editor.delete({ from: 1, to: 2 })).toThrow(RangeError)
  expect(() => editor.setSelection(selection.cursor(2))).toThrow(RangeError)
  expect(editor.delete({ from: 1, to: 3 })).toBe(true)
  expect(editor.snapshot.document.projectedText).toBe('ab')
})

it('re-encodes inserted references while retaining scanned source and projected offsets', () => {
  const reference = { key: 'id', label: '猫' }
  const canonical = encodeReference(reference)
  const spelled = canonical.replaceAll('%7B', '%7b')
  const { editor } = mounted<TestReference>({
    document: { source: 'a' + spelled + 'b' },
    config: { references: { codec: referenceCodec, label: item => item.label } }
  })

  expect(editor.snapshot.document.projectedText).toBe('a\uFFFCb')
  editor.setSelection(selection.cursor(2))
  // @ts-expect-error Untrusted callers cannot set the stored spelling.
  editor.insert({ type: 'reference', reference, originalSource: 'unrelated' })
  expect(editor.snapshot.document.source).toBe('a' + spelled + canonical + 'b')
  expect(editor.snapshot.document.projectedText).toBe('a\uFFFC\uFFFCb')
  expect(editor.snapshot.selection).toEqual(selection.cursor(3))
})

it('stops edits when a failed view installation could mix two documents', () => {
  const onChange = vi.fn()
  const editor = createEditor<TestReference>({
    document: { key: 'A', source: 'old' },
    config: {
      references: { codec: referenceCodec, label: item => item.label }
    },
    onChange
  })
  const host = document.createElement('div')
  editor.mount(host, {
    mountReference() {
      throw new Error('render failed')
    }
  })
  cleanup.add(() => editor.dispose())
  const before = editor.snapshot
  const source = encodeReference({ key: 'id', label: 'alice' }) + 'next'

  expect(() => editor.openDocument({ key: 'B', source })).toThrow(
    'render failed'
  )
  expect(editor.disposed).toBe(true)
  expect(editor.insert('x')).toBe(false)
  expect(editor.undo()).toBe(false)
  expect(editor.snapshot).toBe(before)
  expect(onChange).not.toHaveBeenCalled()

  const replacement = createEditor()
  cleanup.add(() => replacement.dispose())
  replacement.mount(host)
})

it('keeps the committed document if a change listener throws', () => {
  const { editor } = mounted({ document: { key: 'A', source: 'old' } })
  const unsubscribe = editor.onChange(() => {
    throw new Error('notification failed')
  })

  expect(() => editor.openDocument({ key: 'B', source: 'next' })).toThrow(
    'notification failed'
  )
  unsubscribe()
  expect(editor.insert('x')).toBe(true)
  expect(editor.snapshot.document).toMatchObject({ key: 'B', source: 'xnext' })
})

it('discards thenables returned to edit before committing the draft', async () => {
  const { editor } = mounted()
  const before = editor.snapshot
  let draft!: EditorEdit

  function maybeAsync(edit: EditorEdit) {
    draft = edit
    if (edit.insert('discard')) return Promise.resolve()
  }

  expect(() => {
    // @ts-expect-error A conditional promise also requires editAsync.
    editor.edit(maybeAsync)
  }).toThrow(/editAsync/)

  expect(draft.signal.aborted).toBe(true)
  expect(draft.insert('late')).toBe(false)
  expect(editor.snapshot).toBe(before)
  expect(editor.undo()).toBe(false)

  const pending: Promise<boolean> = editor.editAsync(maybeAsync)
  await expect(pending).resolves.toBe(true)
  expect(editor.snapshot.document.source).toBe('discard')
})

it('returns a promise for blocked edits and synchronous callback failures', async () => {
  const { editor } = mounted()

  await expect(
    editor.editAsync(() => {
      throw new Error('failed')
    })
  ).rejects.toThrow('failed')

  editor.setReadonly(true)
  const callback = vi.fn()
  await expect(editor.editAsync(callback)).resolves.toBe(false)
  expect(callback).not.toHaveBeenCalled()
})

it('cancels a stale edit even if the initial selection is restored', async () => {
  const { editor } = mounted({ document: { source: 'abc' } })
  const initial = editor.snapshot.selection
  const gate = Promise.withResolvers<void>()
  let signal!: AbortSignal
  const pending = editor.editAsync(async edit => {
    signal = edit.signal
    edit.insert('first')
    await gate.promise
    expect(edit.insert('late')).toBe(false)
  })

  editor.setSelection(selection.cursor(1))
  editor.setSelection(initial)
  expect(signal.aborted).toBe(true)
  gate.resolve()
  expect(await pending).toBe(false)
  expect(editor.snapshot.document.projectedText).toBe('abc')
  expect(editor.undo()).toBe(false)
})

it('keeps Redo when a draft cancels its text changes and moves only the selection', () => {
  const { editor } = mounted({ document: { source: 'abc' } })
  editor.insert('!')
  expect(editor.undo()).toBe(true)

  const changed = editor.edit(edit => {
    edit.insert('x')
    edit.delete(selection.range(0, 1))
    edit.setSelection(selection.range(3, 1))
  })

  expect(changed).toBe(true)
  expect(editor.snapshot.selection).toEqual(selection.range(3, 1))
  expect(editor.undo()).toBe(false)
  expect(editor.redo()).toBe(true)
  expect(editor.snapshot.document.source).toBe('!abc')
})

it('separates typing triggered synchronously by a change listener from the published edit', () => {
  const { editor } = mounted({ config: { markdown: markdownServices } })

  editor.onChange(({ origin }) => {
    if (origin !== 'edit') return

    for (const data of ['b', 'c']) {
      const event = new InputEvent('beforeinput', {
        inputType: 'insertText',
        data,
        bubbles: true,
        cancelable: true
      })

      editor.element!.dispatchEvent(event)
      expect(event.defaultPrevented).toBe(true)
    }
  })

  editor.insert('a')
  expect(editor.snapshot.document.source).toBe('abc')
  expect(editor.undo()).toBe(true)
  expect(editor.snapshot.document.source).toBe('a')
  expect(editor.snapshot.selection).toEqual(selection.cursor(1))
  expect(editor.undo()).toBe(true)
  expect(editor.snapshot.document.source).toBe('')
  expect(editor.undo()).toBe(false)
  expect(editor.redo()).toBe(true)
  expect(editor.snapshot.document.source).toBe('a')
  expect(editor.redo()).toBe(true)
  expect(editor.snapshot.document.source).toBe('abc')
})

it('awaits a draft and commits line continuation and typing in one history event', async () => {
  const { editor } = mounted({ config: { markdown: markdownServices } })
  expect(
    await editor.editAsync(async edit => {
      edit.insert('- alpha')
      await Promise.resolve()
      edit.insertLineBreak()
      edit.insert('beta')
    })
  ).toBe(true)

  expect(editor.snapshot.document.source).toBe('- alpha\n- beta')
  expect(editor.undo()).toBe(true)
  expect(editor.snapshot.document.source).toBe('')
  expect(editor.undo()).toBe(false)
})

it('discards throwing drafts and isolates the next edit', async () => {
  const onError = vi.fn()
  const { editor } = mounted({ onError })
  const fail = (edit: EditorEdit) => {
    edit.insert('discard')
    throw new Error('stop')
  }
  expect(() => editor.edit(fail)).toThrow('stop')
  await expect(editor.editAsync(async edit => fail(edit))).rejects.toThrow(
    'stop'
  )
  expect(onError).not.toHaveBeenCalled()
  editor.insert('ok')
  expect(editor.snapshot.document.source).toBe('ok')
  expect(editor.undo()).toBe(true)
  expect(editor.snapshot.document.source).toBe('')
})

it.each(['B', 'edited A'])(
  'publishes a fresh document before a synchronous Undo for %s',
  source => {
    const { editor } = mounted({ document: { key: 'a', source: 'A' } })
    editor.insert('edited ')
    const saved: [string | number | undefined, string][] = []

    editor.onChange(({ current }) => {
      expect(editor.snapshot).toBe(current)
      saved.push([current.document.key, current.document.source])
      expect(editor.undo()).toBe(false)
    })

    editor.openDocument({ key: 'b', source })
    expect(saved).toEqual([['b', source]])
    expect(editor.snapshot.selection).toEqual(selection.cursor(0))
    expect(editor.redo()).toBe(false)
  }
)

it.each(['a', 'b'])(
  'only publishes the document opened as %s during edit cancellation',
  async key => {
    const { editor } = mounted({ document: { key: 'a', source: 'A' } })
    const changes: EditorChange[] = []
    editor.onChange(change => changes.push(change))

    const pending = editor.editAsync(async edit => {
      edit.signal.addEventListener('abort', () => {
        editor.openDocument({ key, source: 'B' })
      })
    })

    editor.insert('x')

    expect(await pending).toBe(false)
    expect(changes).toHaveLength(1)
    expect(changes[0]?.current).toBe(editor.snapshot)
    expect(editor.snapshot.document.source).toBe('B')
  }
)

it('stops delivering a change superseded by an earlier listener', () => {
  const { editor } = mounted()
  const initial = editor.snapshot
  const changes: EditorChange[] = []
  const first: EditorChange[] = []

  editor.onChange(change => {
    first.push(change)
    if (change.current.document.source === 'a') editor.insert('b')
  })
  editor.onChange(change => changes.push(change))

  editor.insert('a')

  expect(first).toHaveLength(2)
  expect(first[1]?.previous).toBe(first[0]?.current)
  expect(changes).toHaveLength(1)
  expect(changes[0]?.previous).toBe(initial)
  expect(changes[0]?.current).toBe(editor.snapshot)
  expect(editor.snapshot.document.source).toBe('ab')
})

it('preserves the source change when cancellation moves the caret', async () => {
  const changes: EditorChange[] = []
  const { editor } = mounted({ onChange: change => changes.push(change) })
  const initial = editor.snapshot

  const pending = editor.editAsync(async edit => {
    edit.signal.addEventListener('abort', () => {
      editor.setSelection(selection.cursor(0))
    })
  })

  editor.insert('a')

  expect(await pending).toBe(false)
  expect(changes).toHaveLength(1)
  expect(changes[0]?.previous).toBe(initial)
  expect(changes[0]?.current).toBe(editor.snapshot)
  expect(editor.snapshot.document.source).toBe('a')
  expect(editor.snapshot.selection).toEqual(selection.cursor(0))
})

it('delivers the last edit to every subscriber when the first detaches the input', () => {
  const { editor, mount } = mounted()
  const initial = editor.snapshot
  const listener = vi.fn()
  editor.onChange(() => mount.dispose())
  editor.onChange(listener)

  editor.insert('saved')

  expect(editor.element).toBeUndefined()
  expect(listener).toHaveBeenCalledExactlyOnceWith({
    previous: initial,
    current: editor.snapshot,
    origin: 'edit'
  })
})

it.each(['open', 'unmount', 'edit', 'readonly'])(
  'isolates a reopened document from remaining abort handlers during %s',
  async trigger => {
    const { editor, mount, host } = mounted({
      document: { key: 'same', source: 'old' }
    })

    function onCancel(callback: () => void) {
      return editor.editAsync(({ signal }) => {
        signal.addEventListener('abort', callback)
        return Promise.resolve()
      })
    }

    const reopen = onCancel(() => {
      editor.openDocument({ key: 'same', source: 'newest' })
    })
    const stale = onCancel(() => editor.replaceSource('expired'))

    switch (trigger) {
      case 'open':
        editor.openDocument({ key: 'other', source: 'intermediate' })
        break
      case 'unmount':
        mount.dispose()
        editor.mount(host)
        break
      case 'edit':
        editor.insert('x')
        break
      case 'readonly':
        editor.setReadonly(true)
        editor.setReadonly(false)
        break
    }

    expect(await Promise.all([reopen, stale])).toEqual([false, false])
    expect(editor.snapshot.document).toMatchObject({
      key: 'same',
      source: 'newest'
    })
    expect(editor.undo()).toBe(false)
    editor.replaceSource('current')
    expect(editor.snapshot.document.source).toBe('current')
  }
)

it('allows listeners of a document opened during cancellation to edit it', async () => {
  const { editor } = mounted({ document: { source: 'old' } })

  editor.onChange(({ current }) => {
    if (current.document.source === 'new') editor.replaceSource('updated')
  })

  const pending = editor.editAsync(({ signal }) => {
    signal.addEventListener('abort', () => {
      editor.openDocument({ key: 'next', source: 'new' })
      editor.replaceSource('expired')
    })
    return Promise.resolve()
  })

  editor.insert('x')
  expect(await pending).toBe(false)
  expect(editor.snapshot.document.source).toBe('updated')
})

it('discards replacements from the outgoing draft during cancellation', async () => {
  const changes: EditorChange[] = []
  const { editor } = mounted({
    document: { key: 'old', source: 'first' },
    onChange: change => changes.push(change)
  })
  const initial = editor.snapshot
  const pending = editor.editAsync(({ signal }) => {
    signal.addEventListener('abort', () => editor.replaceSource('obsolete'))
    return Promise.resolve()
  })

  editor.openDocument({ key: 'new', source: 'second' })

  expect(await pending).toBe(false)
  expect(editor.snapshot.document).toMatchObject({
    key: 'new',
    source: 'second'
  })
  expect(changes).toEqual([
    { previous: initial, current: editor.snapshot, origin: 'external' }
  ])
  expect(editor.undo()).toBe(false)
})

it('keeps the document opened by a synchronous suggestion abort handler', () => {
  const query = Promise.withResolvers<undefined>()
  const { editor } = mounted({
    document: { key: 'same', source: 'old' },
    config: {
      suggestions: {
        query({ signal }) {
          signal.addEventListener(
            'abort',
            () => editor.openDocument({ key: 'same', source: 'newest' }),
            { once: true }
          )

          return query.promise
        }
      }
    }
  })
  editor.element!.focus()

  editor.openDocument({ key: 'same', source: 'superseded' })

  expect(editor.snapshot.document.source).toBe('newest')
  query.resolve(undefined)
})

it('stops delivering changes when a listener disposes the editor', () => {
  const { editor } = mounted()
  const listener = vi.fn()
  editor.onChange(() => editor.dispose())
  editor.onChange(listener)

  editor.insert('a')

  expect(listener).not.toHaveBeenCalled()
})

it('isolates a late IME commit and queued suggestions from a reopened draft', async () => {
  const { editor } = mounted({
    document: { key: 'same', source: '@' },
    config: {
      suggestions: {
        duringComposition: () => true,
        query: () => ({
          range: { from: 0, to: 1 },
          items: [{ label: 'old', parts: [{ type: 'text', text: 'old' }] }]
        })
      }
    }
  })

  const old = editor.element!
  const onCompositionEnd = vi.fn()
  editor.onCompositionEnd(onCompositionEnd)
  old.focus()
  old.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
  editor.suggestions.update()
  expect(editor.suggestions.menu?.confirm(0)).toBe(true)

  editor.replaceSource('queued')
  editor.openDocument({ key: 'same', source: 'new' })
  expect(editor.element).not.toBe(old)
  expect(editor.composing).toBe(false)
  expect(editor.suggestions.menu).toBeUndefined()
  old.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }))
  await new Promise(resolve => setTimeout(resolve, 5))

  expect(onCompositionEnd).not.toHaveBeenCalled()
  expect(editor.snapshot.document.source).toBe('new')
  expect(editor.undo()).toBe(false)
  expect(editor.insert('ok ')).toBe(true)
  expect(editor.snapshot.document.source).toBe('ok new')
})

it('publishes the latest external source after composition as a single history event', async () => {
  const { editor } = mounted({ document: { source: 'draft' } })
  const element = editor.element!
  const settled = vi.fn(() => editor.snapshot.document.source)
  editor.onCompositionEnd(settled)

  element.dispatchEvent(
    new CompositionEvent('compositionstart', { bubbles: true })
  )

  editor.replaceSource('older')
  editor.replaceSource('newer')
  expect(editor.snapshot.document.source).toBe('draft')

  element.dispatchEvent(
    new CompositionEvent('compositionend', { bubbles: true })
  )

  editor.replaceSource('latest')
  expect(editor.snapshot.document.source).toBe('draft')

  await vi.waitFor(() => expect(settled).toHaveReturnedWith('latest'))
  expect(editor.undo()).toBe(true)
  expect(editor.snapshot.document.source).toBe('draft')
  expect(editor.undo()).toBe(false)
})

it('reports a failed deferred replacement and keeps the committed draft editable', async () => {
  const cause = new Error('invalid reference')
  const onError = vi.fn()
  const { editor } = mounted<TestReference>({
    document: { key: 7, source: 'draft' },
    onError,
    config: {
      references: {
        codec: {
          ...referenceCodec,
          scan(source) {
            if (source === 'invalid') throw cause
            return []
          }
        },
        label: item => item.label
      }
    }
  })

  const element = editor.element!
  element.dispatchEvent(
    new CompositionEvent('compositionstart', { bubbles: true })
  )

  editor.replaceSource('invalid')

  element.dispatchEvent(
    new CompositionEvent('compositionend', { bubbles: true })
  )

  await vi.waitFor(() =>
    expect(onError).toHaveBeenCalledWith({
      operation: 'replaceSource',
      documentKey: 7,
      cause
    })
  )

  expect(editor.snapshot.document.source).toBe('draft')
  expect(editor.insert('ok')).toBe(true)
  expect(() => editor.replaceSource('invalid')).toThrow(cause)
})

it('holds the mount until abort listeners and DOM teardown have finished', async () => {
  const { editor, mount, host } = mounted({ document: { source: 'draft' } })
  const next = document.createElement('div')
  let failure: unknown

  const edit = editor.editAsync(async ({ signal }) => {
    signal.addEventListener('abort', () => {
      try {
        editor.mount(next)
      } catch (cause) {
        failure = cause
      }
    })
  })

  mount.dispose()
  expect(await edit).toBe(false)
  expect(failure).toBeInstanceOf(Error)
  expect(editor.element).toBeUndefined()
  expect(host.childElementCount).toBe(0)
  expect(next.childElementCount).toBe(0)

  editor.mount(next)
  expect(next.contains(editor.element!)).toBe(true)
  expect(editor.insert('new ')).toBe(true)
  expect(editor.snapshot.document.source).toBe('new draft')
})

it('keeps disposal final when an abort listener disposes the editor during unmount', async () => {
  const { editor, mount, host } = mounted()
  const edit = editor.editAsync(async ({ signal }) => {
    signal.addEventListener('abort', () => editor.dispose())
  })

  mount.dispose()
  expect(await edit).toBe(false)
  expect(editor.disposed).toBe(true)
  expect(() => editor.mount(host)).toThrow(/disposed/)

  const replacement = createEditor()
  cleanup.add(() => replacement.dispose())
  replacement.mount(host)
  expect(host.contains(replacement.element!)).toBe(true)
})

it('keeps a pending document key when the first layout callback replaces its source', () => {
  const { editor, mount, host } = mounted({
    document: { key: 'first', source: 'old' },
    config: { markdown: markdownServices },
    mode: 'source'
  })

  editor.insert('edit')
  mount.dispose()
  editor.setMode('inline')
  editor.openDocument({ key: 'second', source: 'initial' })

  editor.mount(host, {
    onLayoutChange: vi
      .fn()
      .mockImplementationOnce(() => editor.replaceSource('latest'))
  })

  expect(editor.snapshot.document).toMatchObject({
    key: 'second',
    source: 'latest'
  })
  expect(editor.undo()).toBe(false)
})

it('keeps a queued replacement across mounts and folds it into a pending open', () => {
  const { editor, mount, host } = mounted({
    document: { key: 1, source: 'draft' }
  })

  editor.element!.dispatchEvent(
    new CompositionEvent('compositionstart', { bubbles: true })
  )

  editor.replaceSource('queued')
  mount.dispose()

  expect(editor.snapshot.document.source).toBe('draft')
  const next = editor.mount(host)
  expect(editor.snapshot.document.source).toBe('queued')
  expect(editor.undo()).toBe(true)

  next.dispose()
  editor.openDocument({ key: 2, source: 'initial' })
  editor.replaceSource('final')
  editor.mount(host)
  expect(editor.snapshot.document).toMatchObject({ key: 2, source: 'final' })
  expect(editor.undo()).toBe(false)
})

it('notifies composition subscribers after ordinary editing is available again', async () => {
  const { editor } = mounted()
  const settled = vi.fn(() => editor.replaceSource('external'))
  const unsubscribe = editor.onCompositionEnd(settled)
  const compose = () => {
    const element = editor.element!
    element.dispatchEvent(
      new CompositionEvent('compositionstart', { bubbles: true })
    )
    element.dispatchEvent(
      new CompositionEvent('compositionend', { bubbles: true })
    )
  }

  compose()
  expect(settled).not.toHaveBeenCalled()
  await vi.waitFor(() => expect(settled).toHaveBeenCalledOnce())
  expect(editor.snapshot.document.source).toBe('external')
  expect(editor.undo()).toBe(true)

  unsubscribe()
  compose()
  await vi.waitFor(() => expect(editor.composing).toBe(false))
  expect(settled).toHaveBeenCalledOnce()
})

it('expires queued analysis errors and retries when reopening the same key', async () => {
  const onError = vi.fn()
  const { editor } = mounted({
    document: { key: 'same', source: 'old' },
    config: {
      markdown: {
        ...markdownServices,
        analyze(source) {
          if (source === 'old') throw new Error('stale')
          return markdownServices.analyze(source)
        }
      }
    },
    onError
  })

  const failure = editor.analysis
  if (failure.status !== 'failed') throw new Error('Expected failed analysis')

  editor.openDocument({ key: 'same', source: 'new' })
  await Promise.resolve()
  expect(failure.retry()).toBe(false)
  expect(onError).not.toHaveBeenCalled()
  expect(editor.analysis.status).toBe('ready')
})

it('discards an external replacement when scanning its references opens a different draft', () => {
  const switchDocument = vi.fn()
  const { editor } = mounted<TestReference>({
    config: {
      references: {
        codec: {
          ...referenceCodec,
          scan(source) {
            if (source === 'stale') switchDocument()
            return []
          }
        },
        label: item => item.label
      }
    }
  })

  switchDocument.mockImplementation(() =>
    editor.openDocument({ key: 'next', source: 'fresh' })
  )

  editor.replaceSource('stale')

  expect(editor.snapshot.document).toMatchObject({
    key: 'next',
    source: 'fresh'
  })

  expect(editor.undo()).toBe(false)
})

it.each(['onBeforeInput', 'onKeyDown'] as const)(
  'stops the event when %s reopens the same document key',
  callback => {
    const { editor, mount, host } = mounted({
      document: { key: 1, source: 'draft' }
    })

    mount.dispose()
    editor.mount(host, {
      [callback]: () => editor.openDocument({ key: 1, source: 'fresh' })
    })

    const event =
      callback === 'onBeforeInput'
        ? new InputEvent('beforeinput', {
            inputType: 'insertParagraph',
            cancelable: true,
            bubbles: true
          })
        : new KeyboardEvent('keydown', {
            key: 'Enter',
            keyCode: 13,
            cancelable: true,
            bubbles: true
          })

    editor.element!.dispatchEvent(event)

    expect(event.defaultPrevented).toBe(true)
    expect(editor.snapshot.document.source).toBe('fresh')
    expect(editor.undo()).toBe(false)
  }
)

function dispatchWhileSwitchingDrafts(event: Event, markdown: boolean) {
  const { editor } = mounted({
    document: { key: 1, source: 'draft' },
    config: markdown ? { markdown: markdownServices } : {}
  })

  const element = editor.element!
  const text = element.querySelector('p')!.firstChild!
  document.getSelection()!.setBaseAndExtent(text, 0, text, 2)

  editor.onChange(({ current }) => {
    if (current.document.key !== 1) return

    editor.openDocument({ key: 2, source: 'fresh' })
    editor.setSelection(selection.range(0, 2))
  })

  element.dispatchEvent(event)
  expect(event.defaultPrevented).toBe(true)
  expect(editor.snapshot.document).toMatchObject({ key: 2, source: 'fresh' })
  expect(editor.undo()).toBe(false)
}

it.each(['insertText', 'deleteContentBackward', 'deleteContentForward'])(
  'stops %s if synchronizing the DOM selection opens another draft',
  inputType => {
    const event = new InputEvent('beforeinput', {
      inputType,
      data: inputType === 'insertText' ? 'X' : null,
      bubbles: true,
      cancelable: true
    })

    dispatchWhileSwitchingDrafts(event, true)
  }
)

it.each(['Backspace', 'Delete'])(
  'stops %s if synchronizing the DOM selection opens another draft',
  key => {
    const event = new KeyboardEvent('keydown', {
      key,
      keyCode: key === 'Backspace' ? 8 : 46,
      bubbles: true,
      cancelable: true
    })

    dispatchWhileSwitchingDrafts(event, true)
  }
)

it.each(['cut', 'paste'])(
  'stops %s if synchronizing the DOM selection opens another draft',
  type => {
    const event = new Event(type, { bubbles: true, cancelable: true })
    Object.defineProperty(event, 'clipboardData', {
      value: { getData: () => 'stale', setData: vi.fn(), files: [] }
    })

    dispatchWhileSwitchingDrafts(event, false)
  }
)

it.each(['\n', '\r', '\r\n'])(
  'validates single-line sources before replacing history or pending updates (%j)',
  newline => {
    const source = 'a' + newline + 'b'

    expect(() =>
      createEditor({ singleLine: true, document: { source } })
    ).toThrow(RangeError)

    const { editor, mount, host } = mounted({ singleLine: true })
    editor.insert(source)
    expect(editor.snapshot.document.source).toBe('a b')
    expect(editor.insertLineBreak()).toBe(false)

    const before = editor.snapshot
    expect(() => editor.openDocument({ source })).toThrow(RangeError)
    expect(() => editor.replaceSource(source)).toThrow(RangeError)
    expect(editor.snapshot).toBe(before)
    expect(editor.undo()).toBe(true)

    mount.dispose()
    editor.openDocument({ key: 'next', source: 'queued' })
    expect(() => editor.replaceSource(source)).toThrow(RangeError)
    expect(() => editor.openDocument({ source })).toThrow(RangeError)
    editor.mount(host)
    expect(editor.snapshot.document).toMatchObject({
      key: 'next',
      source: 'queued'
    })
  }
)

it('keeps the queued single-line replacement when an invalid update arrives during composition', async () => {
  const { editor } = mounted({ singleLine: true })
  const element = editor.element!

  element.dispatchEvent(
    new CompositionEvent('compositionstart', { bubbles: true })
  )
  editor.replaceSource('queued')
  expect(() => editor.replaceSource('invalid\nsource')).toThrow(RangeError)
  expect(editor.snapshot.document.source).toBe('')

  element.dispatchEvent(
    new CompositionEvent('compositionend', { bubbles: true })
  )
  await vi.waitFor(() => expect(editor.snapshot.document.source).toBe('queued'))
})

it('normalizes single-line text across adjacent parts up to each reference', () => {
  const { editor } = mounted<TestReference>({
    singleLine: true,
    config: { references: { codec: referenceCodec, label: item => item.label } }
  })

  editor.insert([
    { type: 'text', text: 'a\r' },
    { type: 'text', text: '' },
    { type: 'text', text: '\nb\n' },
    { type: 'reference', reference: { key: 'id', label: '猫' } },
    { type: 'text', text: '\rc' }
  ])

  expect(editor.snapshot.document.projectedText).toBe('a b \uFFFC c')
  expect(editor.undo()).toBe(true)
  expect(editor.snapshot.document.source).toBe('')
})

it('keeps multiline reference spellings and normalization out of single-line history', () => {
  const reference = { key: 'id', label: 'x' }
  const { editor } = mounted<TestReference>({
    singleLine: true,
    config: {
      references: {
        codec: { ...referenceCodec, encode: () => 'a\nb' },
        label: item => item.label,
        normalize: () => [{ index: 0, text: 'x\ny' }]
      }
    }
  })

  const before = editor.snapshot
  expect(() => editor.insert({ type: 'reference', reference })).toThrow(
    RangeError
  )
  expect(() =>
    editor.openDocument({ source: encodeReference(reference) })
  ).toThrow(RangeError)
  expect(editor.snapshot).toBe(before)
  expect(editor.undo()).toBe(false)
})

it('can reset a submitted draft without changing its key', () => {
  const { editor } = mounted({ document: { key: 0, source: 'old' } })
  editor.replaceSource('sent')
  editor.openDocument({ key: 0, source: '' })
  expect(editor.undo()).toBe(false)
  expect(editor.snapshot.document.key).toBe(0)
  expect(editor.snapshot.document.source).toBe('')
})

it('retains the old document if normalization throws before opening', () => {
  const { editor } = mounted<TestReference>({
    document: { key: 'a', source: 'draft' },
    config: {
      references: {
        codec: referenceCodec,
        label: item => item.label,
        normalize() {
          throw new Error('invalid reference')
        }
      }
    }
  })

  editor.insert('edited ')
  const previous = editor.snapshot
  const source = encodeReference({ key: 'b', label: 'Bob' })

  expect(() => editor.openDocument({ key: 'b', source })).toThrow(
    'invalid reference'
  )
  expect(editor.snapshot).toBe(previous)
  expect(editor.undo()).toBe(true)
  expect(editor.snapshot.document.key).toBe('a')
  expect(editor.snapshot.document.source).toBe('draft')
})

it('keeps a document and history across mounts and separates document keys', async () => {
  const onChange = vi.fn()
  const { editor, host, mount } = mounted({
    document: { source: 'a' },
    onChange
  })
  editor.replaceSource('b')
  expect(onChange.mock.lastCall?.[0].origin).toBe('external')
  mount.dispose()
  expect(editor.snapshot.document.source).toBe('b')
  expect(editor.insert('ignored')).toBe(false)
  expect(editor.undo()).toBe(false)

  const again = editor.mount(host)
  mount.dispose()
  expect(editor.undo()).toBe(true)
  expect(editor.snapshot.document.source).toBe('a')

  editor.replaceSource('c')
  const pending = editor.editAsync(async edit => {
    await Promise.resolve()
    edit.insert('old')
  })

  editor.openDocument({ key: 'another', source: 'c' })
  expect(await pending).toBe(false)
  expect(editor.undo()).toBe(false)

  again.dispose()
  editor.openDocument({ key: 'third', source: 'other' })
  expect(editor.snapshot.document.source).toBe('c')
  editor.mount(host)
  expect(editor.snapshot.document.source).toBe('other')
  expect(editor.undo()).toBe(false)
  editor.dispose()
  expect(() => editor.mount(host)).toThrow(/disposed/)
})

it('treats cancellation by the draft signal separately from failures in the callback', async () => {
  const { editor } = mounted()
  const pending = editor.editAsync(async edit => {
    await Promise.resolve()
    edit.signal.throwIfAborted()
  })

  editor.insert('a')
  expect(await pending).toBe(false)

  const failed = editor.editAsync(async () => {
    await Promise.resolve()
    throw new Error('other failure')
  })

  editor.insert('b')
  await expect(failed).rejects.toThrow('other failure')
})

it('gives the active menu first refusal on Enter, then the application keymap', () => {
  const app = vi.fn(() => true)
  const { editor } = mounted({
    document: { source: '@' },
    config: {
      suggestions: createSuggestions({
        query: ({ text }) =>
          text === '@'
            ? {
                range: { from: 0, to: 1 },
                items: [
                  { label: 'cat', parts: [{ type: 'text', text: 'cat' }] }
                ]
              }
            : undefined
      }),
      keymap: createKeymap({ Enter: app })
    }
  })

  const element = editor.element!
  const key = () =>
    element.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Enter',
        bubbles: true,
        cancelable: true
      })
    )
  element.focus()
  expect(editor.suggestions.menu?.items[0]?.label).toBe('cat')
  expect(key()).toBe(false)
  expect(editor.snapshot.document.projectedText).toBe('cat')
  expect(app).not.toHaveBeenCalled()
  expect(key()).toBe(false)
  expect(app).toHaveBeenCalledOnce()
})

it('discards a stale completion and prevents an old menu from selecting after a focus change', async () => {
  const gate = Promise.withResolvers<void>()
  const { editor } = mounted({
    config: {
      suggestions: createSuggestions({
        async query({ text }) {
          if (text === '') await gate.promise
          return {
            range: { from: 0, to: text.length },
            items: [{ label: text, parts: [{ type: 'text', text: 'result' }] }]
          }
        }
      })
    }
  })

  const menu = editor.suggestions
  editor.element!.focus()
  editor.insert('new')
  await Promise.resolve()
  const fresh = menu.menu!
  expect(fresh.items[0]?.label).toBe('new')
  gate.resolve()
  await gate.promise
  await Promise.resolve()
  expect(menu.menu).toBe(fresh)
  editor.element!.blur()
  expect(menu.menu).toBeUndefined()
  expect(fresh.confirm(0)).toBe(false)
  expect(editor.snapshot.document.projectedText).toBe('new')
})

it('defers a suggestion selected during composition until input settles', async () => {
  const duringComposition = vi.fn(({ text }: { text: string }) => text === '@')
  const { editor } = mounted({
    document: { source: '@' },
    config: {
      suggestions: createSuggestions({
        duringComposition,
        query: ({ text }) =>
          text === '@'
            ? {
                range: { from: 0, to: 1 },
                items: [
                  { label: 'cat', parts: [{ type: 'text', text: 'cat' }] }
                ]
              }
            : undefined
      })
    }
  })

  const menu = editor.suggestions
  const element = editor.element!
  element.focus()
  element.dispatchEvent(
    new CompositionEvent('compositionstart', { bubbles: true })
  )
  menu.update()
  expect(duringComposition).toHaveBeenCalled()
  expect(menu.menu?.confirm(0)).toBe(true)
  expect(editor.snapshot.document.projectedText).toBe('@')
  element.dispatchEvent(
    new CompositionEvent('compositionend', { bubbles: true })
  )
  await vi.waitFor(() =>
    expect(editor.snapshot.document.projectedText).toBe('cat')
  )
  expect(editor.undo()).toBe(true)
  expect(editor.snapshot.document.projectedText).toBe('@')
})
