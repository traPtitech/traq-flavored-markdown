import { Editor as TiptapEditor } from '@tiptap/core'

import { plainText } from './config.js'
import { createController, isSuggestionEdit } from './internal/controller.js'
import { createDocumentSession } from './internal/documentSession.js'
import { inputExtensions } from './internal/editor.js'
import { createEditorSession } from './internal/editorSession.js'
import { createPasteCommand } from './internal/input/commands.js'
import { createCompositionTracker } from './internal/input/compositionTracker.js'
import { inputDataTransfer } from './internal/input/dataTransfer.js'
import { sourceToContent } from './internal/input/document.js'
import { createInputEventHandlers } from './internal/input/events.js'
import { redoInput, undoInput } from './internal/input/history.js'
import { createPasteQueue } from './internal/input/paste.js'
import { isIOS } from './internal/input/platform.js'
import { createAnalysisAccess } from './internal/markdown/currentAnalysis.js'
import {
  type MarkdownServices,
  getMarkdownServices,
  refreshMarkdown
} from './internal/markdown/services.js'
import { createSuggestionController } from './internal/suggestions.js'
import { modes } from './lifecycle.js'
import type { CreateEditorOptions, Editor } from './types.js'

export function createEditor<R = never>(
  options: CreateEditorOptions<R> = {}
): Editor<R> {
  const { config = {}, singleLine = false } = options
  const references = config.references ?? plainText<R>()
  const { codec } = references
  let readOnly = options.readonly ?? false
  let mode = options.mode ?? modes.inline

  const hostServices = config.markdown
  const markdown = () => !singleLine && mode === modes.inline && !!hostServices
  const editor = (): TiptapEditor => tiptap
  const generation = (): object => documents.generation()
  const dom = createEditorSession<R>({
    editor,
    generation,
    readonly: () => readOnly,
    singleLine: () => singleLine,
    mode: () => mode,
    isComposing: (): boolean => composition.isComposing(),
    suggestions: !!config.suggestions,
    afterMount,
    beforeUnmount: () => documents.unmount()
  })

  if (options.onError) dom.errors.subscribe(options.onError.bind(options))

  const documents = createDocumentSession<R>({
    editor,
    dom,
    codec,
    key: options.document?.key,
    invalidateEdits: () => controller.invalidate(),
    closeSuggestions: () => suggestions.close(),
    cancelPastes: () => pastes.cancelAll(),
    resetComposition: () => composition.reset(),
    publish(key) {
      analysis.reportFailure()
      controller.open(key)
    }
  })

  const access = {
    editor,
    readonly: () => readOnly || dom.disposed() || !documents.active(),
    singleLine: () => singleLine,
    captureError: documents.captureError,
    generation
  }

  const composition = createCompositionTracker({
    view: () => (dom.mounted ? tiptap.view : undefined),
    onChange(composing) {
      if (composing) controller.invalidate()
      dom.setRuntime({ composing })
    },
    onSettled() {
      const generation = documents.generation()
      pastes.settle()
      if (generation !== documents.generation()) return

      suggestions.settle()
      if (generation !== documents.generation()) return

      dom.syncAttributes()

      if (generation === documents.generation()) dom.compositionEnd.emit()
    }
  })
  const { isComposing } = composition
  const pastes = createPasteQueue<R>({
    ...access,
    isComposing,
    pasteParts: createPasteCommand<R>({ ...access, codec })
  })
  const controller = createController<R>({
    ...access,
    codec,
    documentKey: options.document?.key,
    isComposing,
    markdown
  })
  const suggestions = createSuggestionController<R>({
    ...access,
    suggestions: config.suggestions,
    isComposing,
    confirm: controller.confirm
  })

  const inputEvents = createInputEventHandlers({
    isIOS: isIOS(),
    isSingleLine: access.singleLine,
    isComposing,
    isCompositionKeyEvent: composition.isCompositionKeyEvent,
    handleKeyAction(event) {
      if (
        suggestions.onKeyDown(event, engine) ||
        config.keymap?.(event, engine)
      ) {
        return true
      }

      dom.events?.onKeyDown?.(event)
      return event.defaultPrevented
    },
    insertLineBreak: controller.commands.insertLineBreak,
    startComposition: composition.start,
    endComposition: composition.end,
    hideSuggestions: suggestions.close,
    onKeyUp: event => dom.events?.onKeyUp?.(event),
    onBeforeInput: event => dom.events?.onBeforeInput?.(event)
  })

  const services = hostServices && {
    analyze: hostServices.analyze.bind(hostServices),
    render: hostServices.render.bind(hostServices)
  }

  function documentServices() {
    if (!services) throw new Error('Missing Markdown services')

    const scoped: MarkdownServices = {
      ...services,
      reportError(cause, operation = 'preview') {
        const mount = dom.current
        if (!mount) return

        // Preview rendering can run while preparing a new state, before its
        // key is published. Only report failures from the installed state.
        queueMicrotask(() => {
          if (
            mount === dom.current &&
            getMarkdownServices(tiptap.state) === scoped
          ) {
            documents.captureError(operation)(cause)
          }
        })
      }
    }

    return scoped
  }

  const analysis = createAnalysisAccess({
    ...access,
    services,
    isComposing
  })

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

      const state = tiptap.state
      controller.update(transaction)

      if (
        state === tiptap.state &&
        (transaction.docChanged ||
          transaction.selectionSet ||
          appendedTransactions.some(tr => tr.docChanged || tr.selectionSet))
      ) {
        if (isSuggestionEdit(transaction)) suggestions.close()
        else suggestions.update()
      }
    },
    onUpdate: () => dom.events?.onLayoutChange?.(),
    onFocus() {
      dom.setRuntime({ focused: true })
      suggestions.update()
      dom.events?.onFocus?.()
    },
    onBlur() {
      dom.setRuntime({ focused: false })
      suggestions.close()
      dom.events?.onBlur?.()
    }
  })

  function afterMount() {
    dom.setRuntime({ markdown: markdown() })
    analysis.reportFailure()

    if (documents.flush()) return

    if (references.normalize) {
      // Initial content bypasses appendTransaction, unlike later document loads.
      tiptap.view.dispatch(
        refreshMarkdown
          .set(tiptap.state.tr, true)
          .setMeta('addToHistory', false)
      )
    }
  }

  const engine: Editor<R> = {
    ...controller.commands,
    singleLine,
    suggestions,
    mount: dom.mount,
    openDocument: documents.openDocument,
    replaceSource: documents.replaceSource,
    get snapshot() {
      return controller.snapshot
    },
    get element() {
      return dom.element
    },
    get disposed() {
      return dom.disposed()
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
      if (next === mode || dom.disposed()) return
      mode = next
      dom.setRuntime({ markdown: markdown() })
      dom.syncAttributes()
    },
    setReadonly(value) {
      if (dom.disposed() || value === readOnly) return
      readOnly = value

      if (value) documents.cancelPending()
      if (!dom.disposed() && value === readOnly) {
        tiptap.setEditable(!value, false)
      }
    },
    onChange: controller.subscribe,
    onError: dom.errors.subscribe,
    onCompositionEnd: dom.compositionEnd.subscribe,
    focus(position) {
      if (dom.mounted) tiptap.commands.focus(position)
    },
    get analysis() {
      return analysis.read()
    },
    refreshMarkdown: analysis.refresh,
    undo: () =>
      dom.mounted &&
      !access.readonly() &&
      !isComposing() &&
      undoInput(tiptap.view, pastes.undoPending),
    redo: () =>
      dom.mounted &&
      !access.readonly() &&
      !isComposing() &&
      redoInput(tiptap.view),
    dispose() {
      if (dom.disposed()) return
      dom.dispose()
      documents.dispose()
      controller.dispose()
      suggestions.dispose()
      tiptap.destroy()
    }
  }

  controller.initialize()
  if (options.onChange) controller.subscribe(options.onChange.bind(options))

  return engine
}
