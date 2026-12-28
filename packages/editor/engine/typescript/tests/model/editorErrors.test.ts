import { expect, it, onTestFinished, vi } from 'vitest'

import {
  type EditorConfig,
  type EditorErrorEvent,
  createEditor
} from '../../src/index.js'
import { markdownServices } from '../helpers/markdown.js'

function mounted(config: EditorConfig, source = '') {
  const onError = vi.fn<(event: EditorErrorEvent) => void>()
  const editor = createEditor({ config, document: { key: 0, source }, onError })
  const host = document.createElement('div')
  document.body.append(host)
  const mount = editor.mount(host)

  onTestFinished(() => {
    editor.dispose()
    host.remove()
  })

  return { editor, mount, host, onError }
}

it('delivers one immutable analysis event to both subscriptions and permits a fresh retry', async () => {
  const cause = new Error('analysis failed')
  let failing = true
  const { editor, onError } = mounted(
    {
      markdown: {
        ...markdownServices,
        analyze(text) {
          if (failing) throw cause
          return markdownServices.analyze(text)
        }
      }
    },
    'draft'
  )

  const subscriber = vi.fn()
  const unsubscribe = editor.onError(subscriber)
  const failure = editor.analysis
  if (failure.status !== 'failed') throw new Error('Expected failed analysis')

  expect(editor.analysis.status).toBe('failed')
  await Promise.resolve()
  expect(onError).toHaveBeenCalledExactlyOnceWith({
    operation: 'analysis',
    documentKey: 0,
    cause
  })
  expect(subscriber).toHaveBeenCalledOnce()
  const event = subscriber.mock.calls[0]?.[0]
  expect(event).toBe(onError.mock.calls[0]?.[0])
  expect(Object.isFrozen(event)).toBe(true)

  failing = false
  expect(failure.retry()).toBe(true)
  expect(failure.retry()).toBe(false)
  expect(editor.analysis.status).toBe('ready')

  unsubscribe()
  failing = true
  editor.openDocument({ key: 'next', source: 'draft' })
  await Promise.resolve()
  expect(subscriber).toHaveBeenCalledOnce()
  expect(onError).toHaveBeenLastCalledWith({
    operation: 'analysis',
    documentKey: 'next',
    cause
  })
})

it('falls back to the source and reports only the installed preview', async () => {
  const cause = new Error('renderer failed')
  const { editor, onError } = mounted(
    {
      markdown: {
        ...markdownServices,
        render() {
          throw cause
        }
      }
    },
    ':x: tail'
  )

  editor.openDocument({ key: 'next', source: ':x: tail' })
  await Promise.resolve()

  expect(editor.element?.textContent).toBe(':x: tail')
  expect(onError).toHaveBeenCalledExactlyOnceWith({
    operation: 'preview',
    documentKey: 'next',
    cause
  })
})

it.each(['resource_limit', 'unexpected'])(
  'uses a plain newline after a %s probe failure',
  async code => {
    const cause = Object.assign(new Error('probe failed'), { code })
    const { editor, onError } = mounted(
      {
        markdown: {
          ...markdownServices,
          analyze(text) {
            if (text.includes('\uFFFC')) throw cause
            return markdownServices.analyze(text)
          }
        }
      },
      '\r\n'
    )

    expect(editor.insertLineBreak()).toBe(true)
    expect(editor.snapshot.document.source).toBe('\r\n\r\n')
    expect(editor.analysis.status).toBe('ready')
    await Promise.resolve()

    if (code === 'resource_limit') {
      expect(onError).not.toHaveBeenCalled()
    } else {
      expect(onError).toHaveBeenCalledExactlyOnceWith({
        operation: 'lineBreak',
        documentKey: 0,
        cause
      })
    }
  }
)

it('closes failing suggestions and discards rejected queries from a reopened document', async () => {
  const first = Promise.withResolvers<undefined>()
  const cause = new Error('composition check failed')
  const { editor, onError } = mounted({
    suggestions: {
      query: () => first.promise,
      duringComposition() {
        throw cause
      }
    }
  })

  const element = editor.element!
  element.focus()
  editor.openDocument({ key: 0, source: '' })
  first.reject(new Error('stale'))
  await expect(first.promise).rejects.toThrow('stale')
  expect(onError).not.toHaveBeenCalled()

  element.dispatchEvent(
    new CompositionEvent('compositionstart', { bubbles: true })
  )
  editor.suggestions.update()
  expect(editor.suggestions.menu).toBeUndefined()
  expect(onError).toHaveBeenCalledExactlyOnceWith({
    operation: 'suggestions',
    documentKey: 0,
    cause
  })
})

it.each(['reopen', 'remount', 'dispose'])(
  'expires file failures on %s',
  async action => {
    const files = Promise.withResolvers<void>()
    const { editor, mount, host, onError } = mounted({
      clipboard: { files: () => files.promise }
    })
    const event = new Event('paste', { bubbles: true, cancelable: true })

    Object.defineProperty(event, 'clipboardData', {
      value: { getData: () => '', files: [new File([], 'attachment')] }
    })

    editor.element!.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(true)

    if (action === 'reopen') {
      editor.openDocument({ key: 0, source: '' })
    } else if (action === 'remount') {
      mount.dispose()
      editor.mount(host)
    } else {
      editor.dispose()
    }

    files.reject(new Error('stale'))
    await Promise.resolve()
    expect(onError).not.toHaveBeenCalled()
  }
)
