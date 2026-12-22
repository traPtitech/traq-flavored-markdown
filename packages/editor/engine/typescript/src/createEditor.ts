import { Editor as TiptapEditor } from '@tiptap/core'

import { plainText } from './config.js'
import { createController } from './internal/controller.js'
import { inputExtensions } from './internal/editor.js'
import { createInputCommands } from './internal/input/commands.js'
import { createCompositionTracker } from './internal/input/compositionTracker.js'
import { inputDataTransfer } from './internal/input/dataTransfer.js'
import {
  loadInputDocument,
  replaceInputDocument,
  sourceToContent
} from './internal/input/document.js'
import { createInputEventHandlers } from './internal/input/events.js'
import { redoInput, undoInput } from './internal/input/history.js'
import { createPasteQueue } from './internal/input/paste.js'
import { isIOS } from './internal/input/platform.js'
import { createAnalysisAccess } from './internal/markdown/currentAnalysis.js'
import { refreshMarkdown } from './internal/markdown/services.js'
import { createEditorMount } from './internal/mount.js'
import { createSuggestionController } from './internal/suggestions.js'
import { type DocumentKey, modes } from './lifecycle.js'
import type { CreateEditorOptions, Editor, EditorChange } from './types.js'

export function createEditor<R = never>(
  options: CreateEditorOptions<R> = {}
): Editor<R> {
  const { config = {}, singleLine = false } = options
  const references = config.references ?? plainText<R>()
  const { codec } = references
  const listeners = new Set<(change: EditorChange<R>) => void>()
  if (options.onChange) listeners.add(options.onChange)

  let disposed = false
  let readOnly = options.readonly ?? false
  let mode = options.mode ?? modes.inline
  let documentKey = options.documentKey
  let pendingSource:
    { source: string; key: DocumentKey | undefined } | undefined

  const markdown = () =>
    !singleLine && mode === modes.inline && !!config.markdown
  const access = {
    editor: (): TiptapEditor => tiptap,
    readonly: () => readOnly,
    singleLine: () => singleLine,
    onError(error: unknown) {
      if (!disposed) options.onError?.(error)
    }
  }

  const dom = createEditorMount<R>({
    ...access,
    disposed: () => disposed,
    mode: () => mode,
    isComposing: (): boolean => composition.isComposing(),
    suggestions: !!config.suggestions,
    afterMount,
    beforeUnmount() {
      controller.invalidate()
      composition.reset()
      cancelPending()
    }
  })

  const composition = createCompositionTracker({
    view: () => (dom.mounted ? tiptap.view : undefined),
    onChange(composing) {
      if (composing) controller.invalidate()
      dom.setRuntime({ composing })
    },
    onSettled() {
      pastes.settle()
      suggestions.settle()
      dom.syncAttributes()
    }
  })
  const { isComposing } = composition
  const commands = createInputCommands<R>({ ...access, codec })
  const pastes = createPasteQueue<R>({
    ...access,
    isComposing,
    pasteParts: commands.pasteParts
  })
  const suggestions = createSuggestionController<R>({
    ...access,
    suggestions: config.suggestions,
    isComposing,
    insertParts: commands.insertParts
  })
  const controller = createController<R>({
    ...access,
    codec,
    isComposing,
    markdown,
    onChange(change) {
      for (const listener of listeners) listener(change)
    }
  })

  const inputEvents = createInputEventHandlers({
    isIOS: isIOS(),
    isSingleLine: access.singleLine,
    isComposing,
    isCompositionKeyEvent: composition.isCompositionKeyEvent,
    handleKeyAction(event) {
      if (suggestions.onKeyDown(event) || config.keymap?.(event, engine)) {
        return true
      }

      dom.events?.onKeyDown?.(event)
      return event.defaultPrevented
    },
    insertLineBreak: controller.commands.insertLineBreak,
    startComposition: composition.start,
    endComposition: composition.end,
    hideSuggestions: suggestions.hide,
    onKeyUp: event => dom.events?.onKeyUp?.(event),
    onBeforeInput: event => dom.events?.onBeforeInput?.(event)
  })

  const analysis = createAnalysisAccess({
    ...access,
    services: config.markdown,
    isComposing
  })
  const tiptap = new TiptapEditor({
    element: null,
    injectCSS: false,
    extensions: inputExtensions<R>({
      label: reference => references.label(reference),
      singleLine,
      undoPending: pastes.undoPending,
      isComposing,
      ...(references.editText
        ? { editText: references.editText.bind(references) }
        : {}),
      ...(config.markdown
        ? {
            markdown: {
              analyze: config.markdown.analyze,
              render: config.markdown.render.bind(config.markdown),
              reportError: (error: unknown) =>
                queueMicrotask(() => access.onError(error))
            }
          }
        : {}),
      normalize: references.normalize?.bind(references),
      mountReference: dom.mountReference
    }),
    content: sourceToContent(options.source ?? '', codec),
    editable: !readOnly,
    enableCoreExtensions: { keymap: false },
    enableInputRules: false,
    enablePasteRules: false,
    editorProps: {
      attributes: dom.attributes,
      ...inputEvents,
      handleDOMEvents: {
        ...inputEvents.handleDOMEvents,
        ...inputDataTransfer<R>({
          ...access,
          clipboard: config.clipboard,
          label: reference => references.label(reference),
          pastes,
          snapshot: () => controller.snapshot
        })
      }
    },
    onTransaction: ({ transaction, appendedTransactions }) => {
      analysis.reportFailure()
      pastes.map(transaction)
      for (const appended of appendedTransactions) pastes.map(appended)

      if (
        transaction.docChanged ||
        transaction.selectionSet ||
        appendedTransactions.some(tr => tr.docChanged || tr.selectionSet)
      ) {
        suggestions.update()
      }

      controller.update(transaction)
    },
    onUpdate: () => dom.events?.onLayoutChange?.(),
    onFocus() {
      dom.setRuntime({ focused: true })
      suggestions.update()
      dom.events?.onFocus?.()
    },
    onBlur() {
      dom.setRuntime({ focused: false })
      suggestions.hide()
      dom.events?.onBlur?.()
    }
  })

  function cancelPending() {
    suggestions.hide()
    pastes.cancelAll()
  }

  function afterMount() {
    if (pendingSource) {
      const { source, key } = pendingSource
      setSource(source, key)
      pendingSource = undefined
    }

    dom.setRuntime({ markdown: markdown() })

    if (references.normalize) {
      // Initial content bypasses appendTransaction, unlike later document loads.
      tiptap.view.dispatch(
        refreshMarkdown
          .set(tiptap.state.tr, true)
          .setMeta('addToHistory', false)
      )
    }
  }

  function setSource(source: string, key?: DocumentKey) {
    if (disposed) return

    if (!dom.mounted) {
      pendingSource = { source, key }
      return
    }

    if (key !== documentKey) {
      const content = sourceToContent(source, codec)

      cancelPending()
      controller.invalidate(true)
      documentKey = key
      loadInputDocument(tiptap, content)
    } else if (!replaceInputDocument(tiptap, source, codec)) {
      return
    }

    suggestions.hide()
    dom.events?.onLayoutChange?.()
  }

  const engine: Editor<R> = {
    ...controller.commands,
    singleLine,
    suggestions,
    mount: dom.mount,
    setSource,
    get snapshot() {
      return controller.snapshot
    },
    get element() {
      return dom.element
    },
    get disposed() {
      return disposed
    },
    get composing() {
      return isComposing()
    },
    get readonly() {
      return readOnly
    },
    get mode() {
      return mode
    },
    setMode(next) {
      if (next === mode || disposed) return
      mode = next
      dom.setRuntime({ markdown: markdown() })
      dom.syncAttributes()
    },
    setReadonly(value) {
      if (disposed || value === readOnly) return
      readOnly = value

      if (value) {
        controller.invalidate()
        cancelPending()
      }

      tiptap.setEditable(!value, false)
    },
    onChange(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    focus(position) {
      if (dom.mounted) tiptap.commands.focus(position)
    },
    get analysis() {
      return analysis.read()
    },
    refreshMarkdown: analysis.refresh,
    undo: () =>
      dom.mounted &&
      !readOnly &&
      !isComposing() &&
      undoInput(tiptap.view, pastes.undoPending),
    redo: () =>
      dom.mounted && !readOnly && !isComposing() && redoInput(tiptap.view),
    dispose() {
      if (disposed) return
      disposed = true
      listeners.clear()
      if (dom.mounted) dom.unmount()
      else {
        controller.invalidate()
      }
      tiptap.destroy()
    }
  }

  controller.initialize()
  return engine
}
