import type {
  DocumentKey,
  EditorErrorEvent,
  EditorOptions
} from '../lifecycle.js'
import type { EditorChange } from '../types.js'

type Operation = EditorErrorEvent['operation']
export type CaptureError = (operation: Operation) => (cause: unknown) => void

interface Generation {
  documentKey: DocumentKey | undefined
  report?: (event: EditorErrorEvent) => void
}

// A file handoff can outlive the editor. Retain only the originating
// generation so closing it releases every reference to the subscribers.
function reporter(generation: Generation, operation: Operation) {
  return (cause: unknown) => {
    generation.report?.(
      Object.freeze({
        operation,
        documentKey: generation.documentKey,
        cause
      })
    )
  }
}

export function createEditorEvents<R>(options: EditorOptions<R>) {
  let generation: Generation = { documentKey: options.document?.key }

  function channel<T>() {
    const listeners = new Set<(event: T) => void>()

    return {
      subscribe(listener: (event: T) => void) {
        listeners.add(listener)
        return () => listeners.delete(listener)
      },
      emit(event: T) {
        const current = generation

        for (const listener of [...listeners]) {
          if (current !== generation) return
          if (listeners.has(listener)) listener(event)
        }
      },
      clear: () => listeners.clear()
    }
  }

  const changes = channel<EditorChange<R>>()
  const errors = channel<EditorErrorEvent>()
  const compositionEnd = channel<void>()
  generation.report = errors.emit

  if (options.onChange) changes.subscribe(options.onChange.bind(options))
  if (options.onError) errors.subscribe(options.onError.bind(options))

  return {
    changes,
    errors,
    compositionEnd,
    generation: () => generation,
    captureError: (operation: Operation) => reporter(generation, operation),
    reset(documentKey: DocumentKey | undefined) {
      delete generation.report
      generation = { documentKey, report: errors.emit }
    },
    dispose() {
      delete generation.report
      changes.clear()
      errors.clear()
      compositionEnd.clear()
    }
  }
}
