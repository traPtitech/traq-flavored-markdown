import { Editor as TiptapEditor } from '@tiptap/core'

import { plainText } from './config.js'
import { createController } from './internal/controller.js'
import { inputExtensions } from './internal/editor.js'
import { createInputCommands } from './internal/input/commands.js'
import { createCompositionTracker } from './internal/input/compositionTracker.js'
import { inputDataTransfer } from './internal/input/dataTransfer.js'
import {
  prepareInputDocument,
  replaceInputDocument,
  sourceToContent
} from './internal/input/document.js'
import { createInputEventHandlers } from './internal/input/events.js'
import { redoInput, undoInput } from './internal/input/history.js'
import { createPasteQueue } from './internal/input/paste.js'
import { isIOS } from './internal/input/platform.js'
import { createAnalysisAccess } from './internal/markdown/currentAnalysis.js'
import {
  getMarkdownServices,
  refreshMarkdown
} from './internal/markdown/services.js'
import { createEditorMount } from './internal/mount.js'
import { createSuggestionController } from './internal/suggestions.js'
import { type EditorDocumentInput, modes } from './lifecycle.js'
import type { CreateEditorOptions, Editor, EditorChange } from './types.js'

export function createEditor<R = never>(
  options: CreateEditorOptions<R> = {}
): Editor<R> {
  const { config = {}, singleLine = false } = options
  const references = config.references ?? plainText<R>()
  const { codec } = references
  const listeners = new Set<(change: EditorChange<R>) => void>()
  if (options.onChange) listeners.add(options.onChange.bind(options))

  let disposed = false
  let readOnly = options.readonly ?? false
  let mode = options.mode ?? modes.inline
  let pending: EditorDocumentInput | string | undefined

  const hostServices = config.markdown
  const markdown = () => !singleLine && mode === modes.inline && !!hostServices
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
    documentKey: options.document?.key,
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

  const services = hostServices && {
    analyze: hostServices.analyze.bind(hostServices),
    render: hostServices.render.bind(hostServices)
  }

  function documentServices() {
    if (!services) throw new Error('Missing Markdown services')

    const scoped = {
      ...services,
      reportError(error: unknown) {
        queueMicrotask(() => {
          if (!disposed && getMarkdownServices(tiptap.state) === scoped) {
            access.onError(error)
          }
        })
      }
    }

    return scoped
  }

  const analysis = createAnalysisAccess({ ...access, services, isComposing })

  const tiptap = new TiptapEditor({
    element: null,
    injectCSS: false,
    extensions: inputExtensions<R>({
      ...(config.references && { codec }),
      label: reference => references.label(reference),
      singleLine,
      undoPending: pastes.undoPending,
      isComposing,
      ...(references.editText
        ? { editText: references.editText.bind(references) }
        : {}),
      ...(services && { markdown: documentServices }),
      normalize: references.normalize?.bind(references),
      mountReference: dom.mountReference
    }),
    content: sourceToContent(options.document?.source ?? '', codec),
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
    dom.setRuntime({ markdown: markdown() })

    const update = pending
    pending = undefined

    if (typeof update === 'object') {
      openDocument(update)
      return
    }

    if (update !== undefined) replaceSource(update)

    if (references.normalize) {
      // Initial content bypasses appendTransaction, unlike later document loads.
      tiptap.view.dispatch(
        refreshMarkdown
          .set(tiptap.state.tr, true)
          .setMeta('addToHistory', false)
      )
    }
  }

  function replaceSource(source: string) {
    if (disposed) return

    if (!dom.mounted) {
      pending = typeof pending === 'object' ? { ...pending, source } : source
      return
    }

    if (!replaceInputDocument(tiptap, source, codec)) return

    suggestions.hide()
    dom.events?.onLayoutChange?.()
  }

  function openDocument({ source, key }: EditorDocumentInput) {
    if (disposed) return

    if (!dom.mounted) {
      pending = { source, key }
      return
    }

    const next = prepareInputDocument(tiptap, sourceToContent(source, codec))
    cancelPending()
    dom.installDocument(next)
    composition.reset()

    analysis.reportFailure()
    controller.open(key)
    dom.events?.onLayoutChange?.()
  }

  const engine: Editor<R> = {
    ...controller.commands,
    singleLine,
    suggestions,
    mount: dom.mount,
    openDocument,
    replaceSource,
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
