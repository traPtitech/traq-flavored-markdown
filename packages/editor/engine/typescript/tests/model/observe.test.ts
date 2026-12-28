// @vitest-environment node
import { expect, it, vi } from 'vitest'

import { observe } from '../../src/internal/observe.js'

it('releases the abort listener before delivering a result', async () => {
  const { signal } = new AbortController()
  const remove = vi.spyOn(signal, 'removeEventListener')
  const ready = vi.fn(() => {
    expect(remove).toHaveBeenCalledExactlyOnceWith(
      'abort',
      expect.any(Function)
    )
  })
  const fail = vi.fn()

  observe(Promise.resolve('value'), signal, { ready, fail })
  await Promise.resolve()

  expect(ready).toHaveBeenCalledExactlyOnceWith('value')
  expect(fail).not.toHaveBeenCalled()
})

it('reports errors while validating the delivered result', async () => {
  const controller = new AbortController()
  const fail = vi.fn()
  const cause = new Error('invalid result')

  observe(Promise.resolve('value'), controller.signal, {
    ready() {
      throw cause
    },
    fail
  })

  await Promise.resolve()

  expect(fail).toHaveBeenCalledExactlyOnceWith(cause)
})

it.each(['before', 'after'])(
  'ignores results aborted %s registration',
  async timing => {
    const controller = new AbortController()
    const callbacks = { ready: vi.fn(), fail: vi.fn() }

    if (timing === 'before') controller.abort()
    observe(Promise.resolve('value'), controller.signal, callbacks)
    observe(Promise.reject(new Error('stale')), controller.signal, callbacks)
    if (timing === 'after') controller.abort()

    await Promise.resolve()
    expect(callbacks.ready).not.toHaveBeenCalled()
    expect(callbacks.fail).not.toHaveBeenCalled()
  }
)
