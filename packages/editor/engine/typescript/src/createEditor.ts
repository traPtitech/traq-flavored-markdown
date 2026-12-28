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
  const generation = (): object => documentSession.generation()
  const mountSession = createEditorSession<R>({
    editor,
    generation,
    readonly: () => readOnly,
    singleLine: () => singleLine,
    mode: () => mode,
    isComposing: (): boolean => composition.isComposing(),
    suggestions: !!config.suggestions,
    afterMount,
    beforeUnmount: () => documentSession.unmount()
  })

  if (options.onError) {
    mountSession.errors.subscribe(options.onError.bind(options))
  }

  const documentSession = createDocumentSession<R>({
    editor,
    mountSession,
    codec,
    key: options.document?.key,
    invalidateEdits: () => controller.invalidate(),
    closeSuggestions: () => suggestions.close(),
    settleSuggestions: () => suggestions.settle(),
    createPastes: (): ReturnType<typeof createPasteQueue<R>> =>
      createPasteQueue<R>({
        ...access,
        isComposing,
        pasteParts: createPasteCommand<R>({ ...access, codec })
      }),
    isComposing: (): boolean => composition.isComposing(),
    resetInput() {
      composition.reset()
      inputEvents.reset()
    },
    publish(key) {
      analysis.reportFailure()
      controller.open(key)
    }
  })

  const access = {
    editor,
    readonly: () =>
      readOnly || mountSession.disposed() || !documentSession.active(),
    singleLine: () => singleLine,
    captureError: documentSession.captureError,
    generation
  }

  const composition = createCompositionTracker({
    view: () => (mountSession.mounted ? tiptap.view : undefined),
    onChange(composing) {
      const current = generation()
      if (composing) controller.invalidate()
      if (current === generation()) mountSession.setRuntime({ composing })
    },
    onSettled: documentSession.settleComposition
  })
  const { isComposing } = composition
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
    generation,
    isIOS: isIOS(),
    isSingleLine: access.singleLine,
    isComposing,
    isCompositionKeyEvent: composition.isCompositionKeyEvent,
    handleKeyAction(event) {
      const current = generation()

      if (suggestions.onKeyDown(event, engine) || current !== generation()) {
        return true
      }

      if (config.keymap?.(event, engine) || current !== generation()) {
        return true
      }

      mountSession.events?.onKeyDown?.(event)
      return event.defaultPrevented || current !== generation()
    },
    insertLineBreak: controller.commands.insertLineBreak,
    startComposition: composition.start,
    endComposition: composition.end,
    hideSuggestions: suggestions.close,
    onKeyUp: event => mountSession.events?.onKeyUp?.(event),
    onBeforeInput: event => mountSession.events?.onBeforeInput?.(event)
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
        const mount = mountSession.current
        if (!mount) return

        // Preview rendering can run while preparing a new state, before its
        // key is published. Only report failures from the installed state.
        queueMicrotask(() => {
          if (
            mount === mountSession.current &&
            getMarkdownServices(tiptap.state) === scoped
          ) {
            documentSession.captureError(operation)(cause)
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
      undoPending: () => documentSession.pastes.undoPending(),
      isComposing,
      ...(references.editText
        ? { editText: references.editText.bind(references) }
        : {}),
      ...(services && { markdown: documentServices }),
      normalize: references.normalize?.bind(references),
      mountReference: mountSession.mountReference
    }),
    content: sourceToContent(options.document?.source ?? '', codec),
    editable: !readOnly,
    enableCoreExtensions: { keymap: false },
    enableInputRules: false,
    enablePasteRules: false,
    editorProps: {
      attributes: mountSession.attributes,
      ...inputEvents.handlers,
      handleDOMEvents: {
        ...inputEvents.handlers.handleDOMEvents,
        ...inputDataTransfer<R>({
          ...access,
          clipboard: config.clipboard,
          label: reference => references.label(reference),
          get pastes() {
            return documentSession.pastes
          },
          snapshot: () => controller.snapshot
        })
      }
    },
    onTransaction: ({ transaction, appendedTransactions }) => {
      const current = generation()
      const pastes = documentSession.pastes
      analysis.reportFailure()
      if (current !== generation()) return

      pastes.map(transaction)
      for (const appended of appendedTransactions) pastes.map(appended)

      if (current !== generation()) return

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
    onUpdate: () => mountSession.events?.onLayoutChange?.(),
    onFocus() {
      mountSession.setRuntime({ focused: true })
      suggestions.update()
      mountSession.events?.onFocus?.()
    },
    onBlur() {
      mountSession.setRuntime({ focused: false })
      suggestions.close()
      mountSession.events?.onBlur?.()
    }
  })

  function afterMount() {
    mountSession.setRuntime({ markdown: markdown() })
    analysis.reportFailure()

    if (documentSession.flush()) return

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
    mount: mountSession.mount,
    openDocument: documentSession.openDocument,
    replaceSource: documentSession.replaceSource,
    get snapshot() {
      return controller.snapshot
    },
    get element() {
      return mountSession.element
    },
    get disposed() {
      return mountSession.disposed()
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
      if (next === mode || mountSession.disposed()) return
      mode = next
      mountSession.setRuntime({ markdown: markdown() })
      mountSession.syncAttributes()
    },
    setReadonly(value) {
      if (mountSession.disposed() || value === readOnly) return
      readOnly = value

      if (value) documentSession.cancelPending()
      if (!mountSession.disposed() && value === readOnly) {
        tiptap.setEditable(!value, false)
      }
    },
    onChange: controller.subscribe,
    onError: mountSession.errors.subscribe,
    onCompositionEnd: mountSession.compositionEnd.subscribe,
    focus(position) {
      if (mountSession.mounted) tiptap.commands.focus(position)
    },
    get analysis() {
      return analysis.read()
    },
    refreshMarkdown: analysis.refresh,
    undo: () =>
      mountSession.mounted &&
      !access.readonly() &&
      !isComposing() &&
      undoInput(tiptap.view, documentSession.pastes.undoPending),
    redo: () =>
      mountSession.mounted &&
      !access.readonly() &&
      !isComposing() &&
      redoInput(tiptap.view),
    dispose() {
      if (mountSession.disposed()) return
      mountSession.dispose()
      documentSession.dispose()
      controller.dispose()
      suggestions.dispose()
      tiptap.destroy()
    }
  }

  controller.initialize()
  if (options.onChange) controller.subscribe(options.onChange.bind(options))

  return engine
}
