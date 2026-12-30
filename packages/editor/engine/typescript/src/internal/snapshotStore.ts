import type { EditorState } from '@tiptap/pm/state'

import type { EditorChange, EditorSnapshot } from '../types.js'
import type { DocumentLifetime } from './documentLifetime.js'
import { createSnapshots } from './snapshot.js'

type ChangeListener<R> = (change: EditorChange<R>) => void

export function createSnapshotStore<R>(
  initialState: EditorState,
  lifetime: DocumentLifetime,
  invalidateEdits: () => void
) {
  let project = createSnapshots<R>(lifetime.key)
  const listeners = new Map<ChangeListener<R>, EditorSnapshot<R>>()
  let current = project(initialState)

  function subscribe(listener: ChangeListener<R>) {
    if (!listeners.has(listener)) listeners.set(listener, current)

    return () => listeners.delete(listener)
  }

  function publish(
    next: EditorSnapshot<R>,
    origin: EditorChange['origin'],
    cancelled: readonly AbortController[] = []
  ) {
    const changed = current !== next

    if (changed) {
      current = next
      invalidateEdits()
    }

    for (const request of cancelled) request.abort()
    if (!changed) return

    // Cancellation and listeners can reenter. Each listener needs the last
    // snapshot it saw, even if a selection change supersedes a document edit.
    for (const listener of [...listeners.keys()]) {
      if (current !== next) return

      const previous = listeners.get(listener)
      if (!previous || previous === next) continue

      listeners.set(listener, next)
      listener(Object.freeze({ previous, current: next, origin }))
    }
  }

  return {
    subscribe,
    clear: () => listeners.clear(),
    get current() {
      return current
    },
    get project() {
      return project
    },
    update(
      state: EditorState,
      origin: EditorChange['origin'],
      cancelled?: readonly AbortController[]
    ) {
      publish(project(state, current), origin, cancelled)
    },
    open(state: EditorState) {
      project = createSnapshots<R>(lifetime.key)
      publish(project(state), 'external')
    }
  }
}
