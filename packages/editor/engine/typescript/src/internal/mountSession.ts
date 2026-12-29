import type { Editor } from '@tiptap/core'
import type { EditorState } from '@tiptap/pm/state'

import type {
  EditorMode,
  EditorMount,
  EditorMountOptions
} from '../lifecycle.js'
import { createCompositionTracker } from './input/compositionTracker.js'
import {
  type InputRuntimeState,
  inputLifecycleKey,
  inputLifecycleMetadata,
  inputRuntimeFields
} from './input/lifecycle.js'

const hosts = new WeakSet<HTMLElement>()

interface MountHooks {
  afterMount(): void
  beforeUnmount(): void
  startComposition(): void
  settleComposition(): void
}

interface ActiveMount<R> {
  host: HTMLElement
  hooks: MountHooks
  events: EditorMountOptions<R>
  attributes: Readonly<Record<string, string>>
}

type MountState<R> = 'unmounted' | 'unmounting' | 'disposed' | ActiveMount<R>

export function createMountSession<R>(options: {
  editor: () => Editor
  generation: () => object
  readonly: () => boolean
  singleLine: () => boolean
  mode: () => EditorMode
  suggestions: boolean
}) {
  let state: MountState<R> = 'unmounted'

  const active = () => (typeof state === 'object' ? state : undefined)

  const composition = createCompositionTracker({
    view: () => (active() ? options.editor().view : undefined),
    onChange(composing) {
      const current = options.generation()
      if (composing) active()?.hooks.startComposition()
      if (current === options.generation()) setRuntime({ composing })
    },
    onSettled: () => active()?.hooks.settleComposition()
  })

  function setRuntime(update: Partial<InputRuntimeState>) {
    const editor = options.editor()
    if (editor.isDestroyed) return
    const previous = inputLifecycleKey.getState(editor.state)

    if (
      inputRuntimeFields.some(
        key => Object.hasOwn(update, key) && previous?.[key] !== update[key]
      )
    ) {
      editor.view.dispatch(inputLifecycleMetadata.set(editor.state.tr, update))
      active()?.events.onLayoutChange?.()
    }
  }

  function syncAttributes() {
    if (active() && !composition.isComposing()) options.editor().setOptions({})
  }

  function unmount(next: 'unmounting' | 'disposed') {
    const mounted = active()
    state = next
    if (!mounted) return

    // Keep both the editor and the host reserved during synchronous cancellation.
    try {
      try {
        mounted.hooks.beforeUnmount()
        setRuntime({ focused: false, composing: false })
      } finally {
        options.editor().unmount()
      }
    } finally {
      hosts.delete(mounted.host)
      if (state === 'unmounting') state = 'unmounted'
    }
  }

  function mount(
    hooks: MountHooks,
    host: HTMLElement,
    bindings: EditorMountOptions<R> = {}
  ): EditorMount {
    if (state === 'disposed') throw new Error('Editor has been disposed')

    if (state !== 'unmounted' || hosts.has(host)) {
      throw new Error('Editor or host already mounted')
    }

    const editor = options.editor()
    const mounted = {
      hooks,
      host,
      events: bindings,
      attributes: bindings.attributes ?? {},
      setAttributes(next: Readonly<Record<string, string>>) {
        if (state !== mounted) return
        mounted.attributes = next
        syncAttributes()
      },
      dispose() {
        if (state !== mounted) return
        unmount('unmounting')
      }
    }

    state = mounted
    hosts.add(host)

    try {
      editor.mount(host)
      if (state === mounted) hooks.afterMount()
    } catch (error) {
      mounted.dispose()
      throw error
    }

    return mounted
  }

  return {
    mount,
    composition,
    disposed: () => state === 'disposed',
    dispose: () => unmount('disposed'),
    installDocument(document: EditorState) {
      const editor = options.editor()
      // Late IME input belongs to the original contenteditable.
      const remount = composition.isComposing() && active()?.host
      if (remount) editor.unmount()

      editor.view.updateState(document)
      if (remount) editor.mount(remount)
    },
    setRuntime,
    syncAttributes,
    get mounted() {
      return !!active()
    },
    get current() {
      return active()
    },
    get element() {
      return active() ? options.editor().view.dom : undefined
    },
    get events() {
      return active()?.events
    },
    attributes: ({ doc }: EditorState) => ({
      role: 'textbox',
      tabindex: '0',
      dir: 'auto',
      ...(options.suggestions
        ? { 'aria-autocomplete': 'list', 'aria-haspopup': 'listbox' }
        : {}),
      ...active()?.attributes,
      'aria-readonly': String(options.readonly()),
      'aria-multiline': String(!options.singleLine()),
      class: 'markdown-editor-content',
      'data-tfm-editor': '',
      'data-tfm-mode': options.mode(),
      'data-tfm-empty': String(doc.firstChild?.childCount === 0)
    }),
    mountReference(host: HTMLElement, reference: R, label: () => string) {
      const events = active()?.events
      if (events?.mountReference) {
        return events.mountReference(host, reference, label)
      }

      host.textContent = label()
      return () => host.replaceChildren()
    }
  }
}
