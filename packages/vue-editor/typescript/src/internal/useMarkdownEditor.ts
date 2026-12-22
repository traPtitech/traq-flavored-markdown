import { useEditor } from '@tiptap/vue-3'
import { useResizeObserver } from '@vueuse/core'
import { type Ref, computed, nextTick, onBeforeUnmount, watch } from 'vue'

import { plainText } from '../config.js'
import type { EditorConfig, MarkdownEditorHandle } from '../types.js'
import { inputExtensions } from './editor.js'
import { createInputCommands } from './input/commands.js'
import { checkedDocumentRange, projectedRange } from './input/coordinates.js'
import { inputDataTransfer } from './input/dataTransfer.js'
import {
  loadInputDocument,
  readInputDocument,
  replaceInputDocument,
  sourceToContent
} from './input/document.js'
import { createInputEventHandlers } from './input/events.js'
import {
  type InputRuntimeState,
  inputLifecycleKey,
  inputLifecycleMetadata,
  inputRuntimeFields
} from './input/lifecycle.js'
import { createPasteQueue } from './input/paste.js'
import { isIOS } from './input/platform.js'
import { editorTextBetween } from './input/text.js'
import useInputComposition from './input/useComposition.js'
import { registerEditor } from './integration.js'
import {
  currentAnalysisFailure,
  resetDocumentAnalysis
} from './markdown/analysis.js'
import { markdownLineBreak } from './markdown/lineBreak.js'
import { refreshMarkdown } from './markdown/services.js'
import { useSuggestions } from './useSuggestions.js'

interface MarkdownEditorOptions<R> {
  model: Ref<string>
  config: EditorConfig<R>
  props: {
    singleLine: boolean
    readonly: boolean
    markdown: boolean
    documentKey?: string | number | undefined
  }

  attributes: (activeIndex?: number) => Record<string, string>
  onKeyDown: (event: KeyboardEvent) => void
  onKeyUp: (event: KeyboardEvent) => void
  onBeforeInput: (event: InputEvent) => void
  onFocus: () => void
  onBlur: () => void
  onLayoutChange: () => void
  onError: (error: unknown) => void
}

export default function useMarkdownEditor<R>(
  options: MarkdownEditorOptions<R>
) {
  const { model, props, config } = options
  const reportedFailures = new WeakSet<object>()
  const references = config.references ?? plainText<R>()
  const access = {
    editor: () => editor.value,
    readonly: () => props.readonly,
    singleLine: () => props.singleLine,
    onError: options.onError
  }

  const updateInputRuntimeState = (runtime: Partial<InputRuntimeState>) => {
    const current = editor.value
    if (!current || current.isDestroyed) return

    const previous = inputLifecycleKey.getState(current.state)

    if (
      inputRuntimeFields.every(
        key => !Object.hasOwn(runtime, key) || previous?.[key] === runtime[key]
      )
    ) {
      return
    }

    current.view.dispatch(inputLifecycleMetadata.set(current.state.tr, runtime))
    nextTick(options.onLayoutChange)
  }

  const composition = useInputComposition({
    view: () => editor.value?.view,
    onChange: composing => updateInputRuntimeState({ composing }),
    onSettled: () =>
      nextTick(() => {
        pastes.settle()
        suggestions.update()
        syncEditorAttributes()
      })
  })

  const { isComposing } = composition
  const commands = createInputCommands<R>({
    ...access,
    codec: config.references
  })
  const pastes = createPasteQueue({ ...access, isComposing })
  const suggestions = useSuggestions({
    ...access,
    suggestions: config.suggestions,
    isComposing,
    insertParts: commands.insertParts
  })

  const insertLineBreak: MarkdownEditorHandle<R>['insertLineBreak'] = (
    options = {}
  ) => {
    const current = editor.value
    if (
      !current ||
      current.isDestroyed ||
      props.readonly ||
      props.singleLine ||
      isComposing()
    ) {
      return
    }

    if (!props.markdown || !config.markdown) {
      commands.insertText('\n')
      return
    }

    current.view.dispatch(markdownLineBreak(current.state, options))
    current.view.focus()
  }

  const inputEvents = createInputEventHandlers({
    isIOS: isIOS(),
    isSingleLine: access.singleLine,
    isComposing,
    isCompositionKeyEvent: composition.isCompositionKeyEvent,
    handleKeyAction(event) {
      if (suggestions.onKeyDown(event)) return true

      options.onKeyDown(event)
      return event.defaultPrevented
    },
    insertLineBreak,
    startComposition: composition.start,
    endComposition: composition.end,
    hideSuggestions: suggestions.hide,
    onKeyUp: options.onKeyUp,
    onBeforeInput(event) {
      if (event.inputType === 'historyUndo' && pastes.undoPending()) {
        event.preventDefault()
        return
      }
      options.onBeforeInput(event)
    }
  })

  const editorAttributes = computed(() =>
    options.attributes(suggestions.menu.value?.activeIndex)
  )

  const editor: ReturnType<typeof useEditor> = useEditor({
    extensions: inputExtensions<R>({
      label: reference => references.label(reference),
      singleLine: props.singleLine,
      undoPending: pastes.undoPending,
      ...(references.editText
        ? { editText: references.editText.bind(references) }
        : {}),
      isComposing,
      ...(config.markdown
        ? {
            markdown: {
              analyze: config.markdown.analyze,
              render: config.markdown.render.bind(config.markdown),
              reportError: (error: unknown) =>
                queueMicrotask(() => options.onError(error))
            }
          }
        : {}),
      normalize: references.normalize?.bind(references)
    }),

    content: sourceToContent(model.value, references),
    editable: !props.readonly,
    enableCoreExtensions: { keymap: false },
    enableInputRules: false,
    enablePasteRules: false,

    editorProps: {
      attributes: ({ doc }) => ({
        ...editorAttributes.value,
        'data-is-empty': String(doc.firstChild?.childCount === 0)
      }),

      ...inputEvents,
      handleDOMEvents: {
        ...inputEvents.handleDOMEvents,
        ...inputDataTransfer<R>({
          ...access,
          ...commands,
          clipboard: config.clipboard,
          label: reference => references.label(reference),
          pastes
        })
      }
    },

    onTransaction: ({ editor: current, transaction, appendedTransactions }) => {
      const failure =
        config.markdown &&
        currentAnalysisFailure(current.state.doc, config.markdown.analyze)
      if (failure && !reportedFailures.has(failure)) {
        reportedFailures.add(failure)
        queueMicrotask(() => options.onError(failure.error))
      }

      pastes.map(transaction)
      for (const appended of appendedTransactions) pastes.map(appended)

      if (
        transaction.docChanged ||
        transaction.selectionSet ||
        appendedTransactions.some(tr => tr.docChanged || tr.selectionSet)
      ) {
        suggestions.update()
      }
    },

    onUpdate: ({ editor: current }) => {
      model.value = readInputDocument(current, references)
      nextTick(options.onLayoutChange)
    },

    onFocus: () => {
      updateInputRuntimeState({ focused: true })
      suggestions.update()
      options.onFocus()
    },

    onBlur: () => {
      updateInputRuntimeState({ focused: false })
      suggestions.hide()
      options.onBlur()
    }
  })

  watch(editor, (current, _previous, onCleanup) => {
    if (!current) return

    onCleanup(registerEditor(current))

    if (references.normalize) {
      // Initial content bypasses appendTransaction, unlike later document loads.
      current.view.dispatch(
        refreshMarkdown
          .set(current.state.tr, true)
          .setMeta('addToHistory', false)
      )
    }
  })

  watch([editor, () => props.markdown], () =>
    updateInputRuntimeState({
      markdown: !props.singleLine && props.markdown && !!config.markdown
    })
  )

  const syncEditorAttributes = () => {
    const current = editor.value
    if (current && !current.isDestroyed && !isComposing()) {
      current.setOptions({})
    }
  }

  watch([editor, editorAttributes], syncEditorAttributes)

  watch([model, () => props.documentKey], ([value, key], [, previousKey]) => {
    const current = editor.value
    if (!current) return

    const reset = key === undefined || key !== previousKey
    const changed = reset
      ? loadInputDocument(current, value, key !== previousKey, references)
      : replaceInputDocument(current, value, references)

    if (!changed) return

    if (reset) pastes.cancelAll()
    suggestions.hide()
    options.onLayoutChange()
  })

  watch(
    () => props.readonly,
    value => {
      editor.value?.setEditable(!value, false)

      if (value) {
        suggestions.hide()
        pastes.cancelAll()
      }
    }
  )

  onBeforeUnmount(() => {
    suggestions.hide()
    pastes.cancelAll()
  })

  const element = computed(() => editor.value?.view.dom)
  useResizeObserver(element, options.onLayoutChange)

  function mounted() {
    const current = editor.value
    if (!current || current.isDestroyed) {
      throw new Error('Editor is not mounted')
    }

    return current
  }

  const handle: MarkdownEditorHandle<R> = {
    get element() {
      return element.value
    },
    focus: position => editor.value?.commands.focus(position),
    refreshMarkdown() {
      if (!config.markdown) return

      const current = mounted()
      resetDocumentAnalysis(current.state.doc, config.markdown.analyze)
      current.view.dispatch(refreshMarkdown.set(current.state.tr, true))
    },
    getSelection() {
      const { doc, selection } = mounted().state
      return projectedRange(doc, selection)
    },
    setSelection(range) {
      if (isComposing()) return

      const current = mounted()
      const text = editorTextBetween(current.state.doc)
      current.commands.setTextSelection(checkedDocumentRange(text, range))
    },
    getSnapshot() {
      const current = mounted()
      return Object.freeze({
        value: readInputDocument(current, references),
        text: editorTextBetween(current.state.doc),
        selection: handle.getSelection()
      })
    },
    insertParts(parts, { range, focus } = {}) {
      if (isComposing()) return

      commands.insertParts(
        parts,
        range
          ? checkedDocumentRange(editorTextBetween(mounted().state.doc), range)
          : undefined,
        focus
      )
    },
    insertText(text, options) {
      handle.insertParts([{ type: 'text', text }], options)
    },
    insertLineBreak
  }

  return { editor, menu: suggestions.menu, handle }
}
