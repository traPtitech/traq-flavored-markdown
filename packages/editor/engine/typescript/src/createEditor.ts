import { Editor as TiptapEditor } from '@tiptap/core'

import { plainText } from './config.js'
import { createController } from './internal/controller.js'
import { createDocumentLifetime } from './internal/documentLifetime.js'
import { createDocumentSession } from './internal/documentSession.js'
import { inputExtensions } from './internal/editor.js'
import { inputDataTransfer } from './internal/input/dataTransfer.js'
import { sourceToContent } from './internal/input/document.js'
import { createInputEventHandlers } from './internal/input/events.js'
import {
  isSuggestionEdit,
  redoInput,
  undoInput
} from './internal/input/history.js'
import { createPasteQueue } from './internal/input/paste.js'
import { isIOS } from './internal/input/platform.js'
import { assertSingleLine } from './internal/input/singleLine.js'
import { createAnalysisAccess } from './internal/markdown/currentAnalysis.js'
import { refreshMarkdown } from './internal/markdown/services.js'
import { createMountSession } from './internal/mountSession.js'
import { createSuggestionController } from './internal/suggestions.js'
import { modes } from './lifecycle.js'
import type { CreateEditorOptions, Editor } from './types.js'

export function createEditor<R = never>(
  options: CreateEditorOptions<R> = {}
): Editor<R> {
  const { config = {}, singleLine = false } = options
  const initialSource = options.document?.source ?? ''
  if (singleLine) assertSingleLine(initialSource)

  const references = config.references ?? plainText<R>()
  const { codec } = references
  let readOnly = options.readonly ?? false
  let mode = options.mode ?? modes.inline

  const markdownServices = config.markdown
  const isInlineMarkdownEnabled = () =>
    !singleLine && mode === modes.inline && !!markdownServices
  const editor = (): TiptapEditor => tiptap
  const lifetime = createDocumentLifetime(options.document?.key)
  const { generation, captureError } = lifetime
  const mountSession = createMountSession<R>({
    editor,
    generation,
    readonly: () => readOnly,
    singleLine: () => singleLine,
    mode: () => mode,
    suggestions: !!config.suggestions
  })

  const { composition } = mountSession
  const { isComposing } = composition
  const isEditBlocked = () =>
    readOnly || mountSession.disposed() || !lifetime.active()
  const access = {
    editor,
    readonly: isEditBlocked,
    singleLine: () => singleLine,
    captureError,
    createRequest: lifetime.createRequest,
    generation,
    isComposing
  }

  const analysis = createAnalysisAccess({
    ...access,
    services: markdownServices,
    mount: () => mountSession.current
  })

  const suggestions = createSuggestionController<R>({
    ...access,
    suggestions: config.suggestions,
    confirm: callback => controller.confirm(callback)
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
    insertLineBreak: options => controller.commands.insertLineBreak(options),
    startComposition: composition.start,
    endComposition: composition.end,
    hideSuggestions: suggestions.close,
    onKeyUp: event => mountSession.events?.onKeyUp?.(event),
    onBeforeInput: event => mountSession.events?.onBeforeInput?.(event)
  })

  const documentSession = createDocumentSession<R>({
    editor,
    singleLine,
    mountSession,
    codec,
    lifetime,
    invalidateEdits: () => controller.invalidate(),
    closeSuggestions: suggestions.close,
    settleSuggestions: suggestions.settle,
    createPastes: () =>
      createPasteQueue<R>({
        ...access,
        pasteParts: controller.paste
      }),
    resetInput() {
      composition.reset()
      inputEvents.reset()
    },
    disposeEditor: () => engine.dispose(),
    publish() {
      analysis.reportFailure()
      controller.open()
    }
  })

  const tiptap = new TiptapEditor({
    element: null,
    injectCSS: false,
    extensions: inputExtensions<R>({
      ...(config.references && { codec }),
      label: reference => references.label(reference),
      singleLine,
      undoPending: documentSession.undoPending,
      isComposing,
      ...(references.editText
        ? { editText: references.editText.bind(references) }
        : {}),
      ...(markdownServices && { markdown: analysis.documentServices }),
      normalize: references.normalize?.bind(references),
      mountReference: mountSession.mountReference
    }),
    content: sourceToContent(initialSource, codec),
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
      if (mountSession.disposed() || !lifetime.active()) return

      const current = generation()
      analysis.reportFailure()
      if (current !== generation()) return

      const cancelled = documentSession.mapPastes(
        transaction,
        appendedTransactions
      )

      const state = tiptap.state
      controller.update(transaction, cancelled)

      if (
        current === generation() &&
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
      const current = generation()
      mountSession.setRuntime({ focused: true })
      if (current !== generation()) return

      suggestions.update()
      if (current === generation()) mountSession.events?.onFocus?.()
    },
    onBlur() {
      const current = generation()
      mountSession.setRuntime({ focused: false })
      if (current !== generation()) return

      suggestions.close()
      if (current === generation()) mountSession.events?.onBlur?.()
    }
  })

  const controller = createController<R>({
    editor: tiptap,
    codec,
    lifetime,
    singleLine: access.singleLine,
    readonly: access.readonly,
    isComposing,
    markdown: isInlineMarkdownEnabled
  })

  const hooks = {
    afterMount,
    beforeUnmount: documentSession.unmount,
    startComposition: controller.invalidate,
    settleComposition: documentSession.settleComposition
  }

  function afterMount() {
    mountSession.setRuntime({ markdown: isInlineMarkdownEnabled() })
    analysis.reportFailure()

    if (documentSession.flushPendingDocument()) return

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
    mount: (host, bindings) => mountSession.mount(hooks, host, bindings),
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
      mountSession.setRuntime({ markdown: isInlineMarkdownEnabled() })
      mountSession.syncAttributes()
    },
    setReadonly(value) {
      if (mountSession.disposed() || value === readOnly) return
      readOnly = value

      if (value) documentSession.cancelInteractions()
      if (!mountSession.disposed() && value === readOnly) {
        tiptap.setEditable(!value, false)
      }
    },
    onChange: controller.subscribe,
    onError: lifetime.errors.subscribe,
    onCompositionEnd: lifetime.compositionEnd.subscribe,
    focus(position) {
      if (mountSession.mounted) tiptap.commands.focus(position)
    },
    get analysis() {
      return analysis.read()
    },
    refreshMarkdown: analysis.refresh,
    undo: () =>
      mountSession.mounted &&
      !isEditBlocked() &&
      !isComposing() &&
      undoInput(tiptap.view, documentSession.undoPending),
    redo: () =>
      mountSession.mounted &&
      !isEditBlocked() &&
      !isComposing() &&
      redoInput(tiptap.view),
    dispose() {
      if (mountSession.disposed()) return
      try {
        mountSession.dispose()
      } finally {
        documentSession.dispose()
        controller.dispose()
        suggestions.dispose()
        tiptap.destroy()
      }
    }
  }

  if (options.onError) lifetime.errors.subscribe(options.onError.bind(options))
  if (options.onChange) controller.subscribe(options.onChange.bind(options))

  return engine
}
