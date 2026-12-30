import type { Editor } from '@tiptap/core'
import { assertEditorRange } from '@traq-flavored-markdown/editor-core'

import type { EditorEdit } from '../commands.js'
import { type EditorSuggestions, createKeymap } from '../config.js'
import type { Editor as MarkdownEditor } from '../lifecycle.js'
import type {
  SuggestionConfirmation,
  SuggestionMenuState,
  SuggestionResult
} from '../suggestions.js'
import type { CaptureError } from './documentLifetime.js'
import { hasInsertion } from './input/commands.js'
import { documentToProjectedRange } from './input/coordinates.js'
import { documentProjection } from './input/document.js'
import { observe } from './observe.js'

interface Request<R> {
  provider: EditorSuggestions<R>
  controller: AbortController
  text: string
  atTarget(): boolean
  report(cause: unknown): void
}

export function createSuggestionController<R>(options: {
  suggestions: EditorSuggestions<R> | undefined
  editor: () => Editor | undefined
  readonly: () => boolean
  isComposing: () => boolean
  confirm: (
    callback: (edit: EditorEdit<R>) => unknown
  ) => boolean | Promise<boolean>
  createRequest: () => AbortController
  captureError: CaptureError
}) {
  const listeners = new Set<
    (value: SuggestionMenuState<R> | undefined) => void
  >()
  let menu: SuggestionMenuState<R> | undefined
  let pending: Request<R> | undefined
  let deferred: (() => boolean) | undefined

  function publish(value: SuggestionMenuState<R> | undefined) {
    if (menu === value) return

    menu = value && Object.freeze(value)

    for (const listener of [...listeners]) {
      if (menu !== value) return
      if (listeners.has(listener)) listener(value)
    }
  }

  function close() {
    const visible = !!menu
    const request = pending
    pending = undefined
    deferred = undefined
    try {
      publish(undefined)
    } finally {
      request?.controller.abort()
    }

    return visible
  }

  function activate(index: number) {
    if (!menu || !Number.isInteger(index) || !menu.items[index]) return false

    if (menu.activeIndex !== index) {
      deferred = undefined
      publish({ ...menu, activeIndex: index })
    }

    return true
  }

  function move(delta: number) {
    if (!menu) return false
    const count = menu.items.length
    return activate((menu.activeIndex + delta + count) % count)
  }

  const previous = () => move(-1)
  const next = () => move(1)

  function confirm(index?: number) {
    return menu?.confirm(index ?? menu.activeIndex) ?? false
  }

  function current(request: Request<R>) {
    return pending === request && request.atTarget()
  }

  function commit(
    request: Request<R>,
    choice: Omit<SuggestionConfirmation<R>, 'edit'>
  ) {
    if (!current(request) || options.isComposing()) return false

    close()

    // Closing the menu or aborting the query can itself trigger an edit.
    if (pending || !request.atTarget()) return false

    const { provider, report } = request

    try {
      if (!provider.onConfirm && !hasInsertion(choice.item.parts)) return false

      const result = options.confirm(edit => {
        if (provider.onConfirm) return provider.onConfirm({ edit, ...choice })
        return edit.replace(choice.range, choice.item.parts)
      })

      if (typeof result !== 'boolean') void result.catch(report)
      return true
    } catch (cause) {
      report(cause)
      return false
    }
  }

  function show(request: Request<R>, result: SuggestionResult<R> | undefined) {
    if (!current(request) || !result?.items.length) return

    const { from, to } = result.range
    const range = Object.freeze({ from, to })
    assertEditorRange(request.text, range)
    const items = Object.freeze([...result.items])

    publish({
      items,
      activeIndex: 0,
      confirm(index) {
        const item = items[index]
        if (!item || !current(request)) return false

        const accept = () => commit(request, { range, index, item })
        if (!options.isComposing()) return accept()

        deferred = accept
        return true
      }
    })
  }

  function fail(request: Request<R>, cause: unknown) {
    if (!current(request)) return
    close()
    request.report(cause)
  }

  function update() {
    close()

    const editor = options.editor()
    const provider = options.suggestions

    if (
      pending ||
      !provider ||
      !editor ||
      editor.isDestroyed ||
      !editor.isFocused ||
      options.readonly()
    ) {
      return
    }

    const { doc, selection } = editor.state
    const query = {
      text: documentProjection(doc).projectedText,
      selection: documentToProjectedRange(doc, selection)
    }

    // A later edit may restore the same text and selection. Only this request can commit.
    const request: Request<R> = {
      provider,
      controller: options.createRequest(),
      text: query.text,
      report: options.captureError('suggestions'),
      atTarget: () =>
        !editor.isDestroyed &&
        editor.isFocused &&
        editor.state.doc === doc &&
        editor.state.selection.eq(selection) &&
        !options.readonly()
    }

    pending = request

    try {
      const duringComposition = provider.duringComposition
      const allowed =
        !options.isComposing() ||
        (typeof duringComposition === 'function'
          ? duringComposition.call(provider, query)
          : duringComposition)

      if (!current(request)) return

      if (!allowed) {
        close()
        return
      }

      const result = provider.query({
        ...query,
        signal: request.controller.signal
      })

      if (result && 'then' in result) {
        observe(result, request.controller.signal, {
          ready: value => show(request, value),
          fail: cause => fail(request, cause)
        })
      } else {
        show(request, result)
      }
    } catch (cause) {
      fail(request, cause)
    }
  }

  const defaultKeymap = createKeymap<R>({
    ArrowDown: next,
    ArrowUp: previous,
    Tab: next,
    'Shift+Tab': previous,
    Escape: close,
    Enter() {
      confirm()
      return true
    }
  })

  function onKeyDown(event: KeyboardEvent, editor: MarkdownEditor<R>) {
    if (!menu) {
      if (event.key === 'Escape') close()
      return false
    }

    const suggestions = options.suggestions
    if (!suggestions?.keymap) return defaultKeymap(event, editor)

    const request = pending
    const report = options.captureError('suggestions')

    try {
      return suggestions.keymap(event, editor)
    } catch (cause) {
      if (pending === request) close()
      report(cause)
      return true
    }
  }

  function settle() {
    const commit = deferred
    deferred = undefined

    if (commit) commit()
    else update()
  }

  return {
    get menu() {
      return menu
    },
    subscribe(listener: (value: SuggestionMenuState<R> | undefined) => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    update,
    next,
    previous,
    activate,
    confirm,
    close,
    settle,
    onKeyDown,
    dispose() {
      close()
      listeners.clear()
    }
  }
}
