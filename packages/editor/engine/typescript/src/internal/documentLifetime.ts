import type { EditorErrorEvent } from '../lifecycle.js'
import type { DocumentKey } from '../state.js'

type Operation = EditorErrorEvent['operation']
export type CaptureError = (operation: Operation) => (cause: unknown) => void

interface Generation {
  state: 'installing' | 'active' | 'disposed'
  key: DocumentKey | undefined
  report?: (event: EditorErrorEvent) => void
}

// A file handoff may outlive the editor. Retain only its detachable reporter.
function reporter(generation: Generation, operation: Operation) {
  return (cause: unknown) => {
    generation.report?.(
      Object.freeze({ operation, documentKey: generation.key, cause })
    )
  }
}

export function createDocumentLifetime(key?: DocumentKey) {
  function channel<T>() {
    const listeners = new Set<(event: T) => void>()

    return {
      subscribe(listener: (event: T) => void) {
        listeners.add(listener)
        return () => listeners.delete(listener)
      },
      emit(event: T) {
        const previous = current

        for (const listener of [...listeners]) {
          if (previous !== current) return
          if (listeners.has(listener)) listener(event)
        }
      },
      clear: () => listeners.clear()
    }
  }

  const errors = channel<EditorErrorEvent>()
  const compositionEnd = channel<void>()
  let current: Generation = { state: 'active', key, report: errors.emit }

  let abortOwner: Generation | undefined

  function withAbortOwner(owner: Generation | undefined, run: () => void) {
    const previous = abortOwner
    abortOwner = owner

    try {
      run()
    } finally {
      abortOwner = previous
    }
  }

  // One abort listener can open another document before its siblings run.
  function createRequest(): AbortController {
    const owner = current
    const controller = new AbortController()

    return {
      signal: controller.signal,
      abort: reason => withAbortOwner(owner, () => controller.abort(reason))
    }
  }

  function deactivate() {
    current.state = 'disposed'
    delete current.report
  }

  // Cancellation may synchronously open another document, even with the same key.
  function rotate(cancel: () => void, install?: () => DocumentKey | undefined) {
    if (current.state === 'disposed') return false

    deactivate()
    const next: Generation = { state: 'installing', key: current.key }
    current = next

    function activate() {
      if (current !== next || next.state !== 'installing') return false

      next.state = 'active'
      next.report = errors.emit
      return true
    }

    try {
      cancel()
    } catch (error) {
      // Cancellation precedes any mutation of the editor state.
      activate()
      throw error
    }

    if (current !== next || next.state !== 'installing') return false
    if (install) next.key = install()

    return activate()
  }

  return {
    get key() {
      return current.key
    },
    generation: (): object => current,
    active: () =>
      current.state === 'active' && (!abortOwner || abortOwner === current),
    createRequest,
    publish: (notify: () => void) => withAbortOwner(undefined, notify),
    captureError: (operation: Operation) => reporter(current, operation),
    errors,
    compositionEnd,
    rotate,
    dispose() {
      deactivate()
      errors.clear()
      compositionEnd.clear()
    }
  }
}

export type DocumentLifetime = ReturnType<typeof createDocumentLifetime>
