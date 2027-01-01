import { expect, it, vi } from 'vitest'

import { createDocumentLifetime } from '../../src/internal/documentLifetime.js'

it('retires old notifications before cancellation and publishes the installed key', () => {
  const lifetime = createDocumentLifetime('old')
  const listener = vi.fn()
  lifetime.errors.subscribe(listener)
  const report = lifetime.captureError('files')

  const installed = lifetime.rotate(
    () => {
      expect(lifetime.active()).toBe(false)
      report('late')
    },
    () => 'new'
  )

  expect(installed).toBe(true)
  expect(lifetime.active()).toBe(true)
  report('late again')
  lifetime.captureError('analysis')('current')

  expect(listener).toHaveBeenCalledExactlyOnceWith({
    operation: 'analysis',
    documentKey: 'new',
    cause: 'current'
  })
})

it('only resumes the old document when cancellation fails before installation', () => {
  const lifetime = createDocumentLifetime('old')
  const fail = () => {
    throw new Error('failed')
  }

  expect(() => lifetime.rotate(fail)).toThrow('failed')
  expect(lifetime.active()).toBe(true)
  expect(lifetime.key).toBe('old')

  expect(() => lifetime.rotate(vi.fn(), fail)).toThrow('failed')
  expect(lifetime.active()).toBe(false)
})

it('honors a nested handoff even when all keys match', () => {
  const lifetime = createDocumentLifetime('same')
  const stale = vi.fn(() => 'same')
  const initial = lifetime.generation()
  const installed = lifetime.rotate(() => {
    lifetime.rotate(vi.fn(), () => 'same')
  }, stale)

  expect(installed).toBe(false)
  expect(stale).not.toHaveBeenCalled()
  expect(lifetime.generation()).not.toBe(initial)
  expect(lifetime.active()).toBe(true)
})

it('restores the request owner after a nested notification throws', () => {
  const lifetime = createDocumentLifetime('same')
  const request = lifetime.createRequest()
  const activity: boolean[] = []

  request.signal.addEventListener('abort', () => {
    activity.push(lifetime.active())
    lifetime.rotate(vi.fn(), () => 'same')

    try {
      lifetime.publish(() => {
        activity.push(lifetime.active())
        throw new Error('notification failed')
      })
    } catch {
      activity.push(lifetime.active())
    }
  })

  request.abort()
  expect(activity).toEqual([true, true, false])
  expect(lifetime.active()).toBe(true)
})

it('stops event delivery when a listener switches documents', () => {
  const lifetime = createDocumentLifetime()
  const next = vi.fn()
  lifetime.compositionEnd.subscribe(() => lifetime.rotate(vi.fn()))
  lifetime.compositionEnd.subscribe(next)
  lifetime.compositionEnd.emit()
  expect(next).not.toHaveBeenCalled()
})

it('keeps disposal terminal during cancellation', () => {
  const lifetime = createDocumentLifetime()
  const install = vi.fn(() => 'discarded')
  expect(lifetime.rotate(lifetime.dispose, install)).toBe(false)
  expect(lifetime.rotate(vi.fn(), install)).toBe(false)
  expect(install).not.toHaveBeenCalled()
  expect(lifetime.active()).toBe(false)
})
