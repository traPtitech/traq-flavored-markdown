import type { Editor } from '@tiptap/core'
import type { EditorState } from '@tiptap/pm/state'

import type {
  EditorMode,
  EditorMount,
  EditorMountOptions
} from '../lifecycle.js'
import {
  type InputRuntimeState,
  inputLifecycleKey,
  inputLifecycleMetadata,
  inputRuntimeFields
} from './input/lifecycle.js'

const hosts = new WeakSet<HTMLElement>()

export function createEditorMount<R>(options: {
  editor: () => Editor
  disposed: () => boolean
  readonly: () => boolean
  singleLine: () => boolean
  mode: () => EditorMode
  isComposing: () => boolean
  suggestions: boolean
  afterMount: () => void
  beforeUnmount: () => void
}) {
  let active: (EditorMount & { host: HTMLElement }) | undefined
  let events: EditorMountOptions<R> | undefined
  let attributes: Readonly<Record<string, string>> = {}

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
      events?.onLayoutChange?.()
    }
  }

  function syncAttributes() {
    if (active && !options.isComposing()) options.editor().setOptions({})
  }

  function mount(
    host: HTMLElement,
    bindings: EditorMountOptions<R> = {}
  ): EditorMount {
    if (options.disposed()) throw new Error('Editor has been disposed')

    if (active || hosts.has(host)) {
      throw new Error('Editor or host already mounted')
    }

    const editor = options.editor()
    const mounted = {
      host,
      setAttributes(next: Readonly<Record<string, string>>) {
        if (active !== mounted) return
        attributes = next
        syncAttributes()
      },
      dispose() {
        if (active !== mounted) return
        active = undefined
        events = undefined
        attributes = {}

        try {
          options.beforeUnmount()
          setRuntime({ focused: false, composing: false })
        } finally {
          hosts.delete(host)
          editor.unmount()
        }
      }
    }

    active = mounted
    hosts.add(host)
    events = bindings
    attributes = bindings.attributes ?? {}

    try {
      editor.mount(host)
      options.afterMount()
    } catch (error) {
      mounted.dispose()
      throw error
    }

    return mounted
  }

  return {
    mount,
    installDocument(state: EditorState) {
      const editor = options.editor()
      // Late IME input belongs to the original contenteditable.
      const remount = options.isComposing() && active?.host
      if (remount) editor.unmount()

      editor.view.updateState(state)
      if (remount) editor.mount(remount)
    },
    setRuntime,
    syncAttributes,
    get mounted() {
      return !!active
    },
    get current() {
      return active
    },
    get element() {
      return active ? options.editor().view.dom : undefined
    },
    get events() {
      return events
    },
    unmount() {
      active?.dispose()
    },
    attributes: ({ doc }: EditorState) => ({
      role: 'textbox',
      tabindex: '0',
      dir: 'auto',
      ...(options.suggestions
        ? { 'aria-autocomplete': 'list', 'aria-haspopup': 'listbox' }
        : {}),
      ...attributes,
      'aria-readonly': String(options.readonly()),
      'aria-multiline': String(!options.singleLine()),
      class: 'markdown-editor-content',
      'data-tfm-editor': '',
      'data-tfm-mode': options.mode(),
      'data-tfm-empty': String(doc.firstChild?.childCount === 0)
    }),
    mountReference(host: HTMLElement, reference: R, label: () => string) {
      if (events?.mountReference) {
        return events.mountReference(host, reference, label)
      }

      host.textContent = label()
      return () => host.replaceChildren()
    }
  }
}
