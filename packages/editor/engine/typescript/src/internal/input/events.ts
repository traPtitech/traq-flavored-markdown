import type { EditorProps } from '@tiptap/pm/view'

import type { MarkdownLineBreakOptions } from '../../commands.js'
import { acceptsBeforeInput } from './editEvents.js'
import { syncInputSelection } from './selection.js'
import { createVerticalNavigation } from './verticalNavigation.js'

type Options = {
  generation: () => object
  isIOS: boolean
  isSingleLine: () => boolean
  isComposing: () => boolean
  isCompositionKeyEvent: (event: KeyboardEvent) => boolean
  handleKeyAction: (event: KeyboardEvent) => boolean
  insertLineBreak: (options: MarkdownLineBreakOptions) => void
  startComposition: () => void
  endComposition: () => void
  hideSuggestions: () => void
  onKeyUp: (event: KeyboardEvent) => void
  onBeforeInput: (event: InputEvent) => void
}

export function createInputEventHandlers(options: Options) {
  const verticalNavigation = createVerticalNavigation()
  let pendingIOSEnter: KeyboardEvent | undefined

  function reset() {
    pendingIOSEnter = undefined
    verticalNavigation.reset()
  }

  const handlers: Pick<EditorProps, 'handleKeyDown' | 'handleDOMEvents'> = {
    handleKeyDown: (view, event) => {
      if (options.isCompositionKeyEvent(event) || options.isComposing()) {
        verticalNavigation.reset()
        return false
      }

      if (options.handleKeyAction(event)) {
        verticalNavigation.reset()
        return true
      }

      if (!options.isSingleLine() && verticalNavigation.move(view, event)) {
        return true
      }

      if (event.key === 'Enter') {
        options.insertLineBreak({
          continueItem:
            event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey
        })

        return true
      }

      return false
    },

    handleDOMEvents: {
      blur: () => {
        reset()
        return false
      },
      mousedown: () => {
        verticalNavigation.reset()
        return false
      },

      keydown: (_view, event) => {
        pendingIOSEnter = undefined

        // IME の既定動作は許可し、ProseMirror の通常のキー処理だけを止める。
        if (options.isCompositionKeyEvent(event)) return true

        if (
          options.isIOS &&
          event.key === 'Enter' &&
          !event.ctrlKey &&
          !event.altKey &&
          !event.metaKey
        ) {
          // iOS の既定動作を許可し、Enter は続く beforeinput で一度だけ処理する。
          // ProseMirror の遅延 Enter 処理は登録させない。
          pendingIOSEnter = event

          return true
        }

        return false
      },

      compositionstart: () => {
        reset()
        const generation = options.generation()
        options.startComposition()
        if (generation === options.generation()) options.hideSuggestions()

        return false
      },

      compositionend: () => {
        options.endComposition()

        return false
      },

      keyup: (_view, event) => {
        pendingIOSEnter = undefined
        options.onKeyUp(event)

        return false
      },

      beforeinput: (view, event) => {
        const enter = pendingIOSEnter
        pendingIOSEnter = undefined

        if (!acceptsBeforeInput(view, event, options.isComposing)) {
          return false
        }

        const generation = options.generation()
        options.onBeforeInput(event)

        if (generation !== options.generation()) {
          event.preventDefault()
          return true
        }

        if (event.defaultPrevented) return true
        if (verticalNavigation.insertText(view, event)) return true

        if (
          event.inputType === 'insertParagraph' ||
          event.inputType === 'insertLineBreak'
        ) {
          event.preventDefault()

          if (
            !syncInputSelection(view, event) ||
            generation !== options.generation()
          ) {
            return true
          }

          if (enter && options.handleKeyAction(enter)) return true

          options.insertLineBreak({
            continueItem: event.inputType === 'insertLineBreak'
          })

          return true
        }

        return false
      }
    }
  }

  return { handlers, reset }
}
