import type { Document } from '@traq-flavored-markdown/core'

import type { Parser, Processor } from './api.js'
import { MarkdownError } from './errors.js'

// Keep the public handle outside the plan's closure so disposal releases host callbacks too.
function ownExecution<Run>(
  name: 'Parser' | 'Processor',
  run: Run,
  release?: () => void
) {
  let active: Run | undefined = run

  function requireRun(operation: string): Run {
    if (!active) {
      throw new MarkdownError(
        { code: 'disposed', message: name + ' is disposed' },
        operation
      )
    }

    return active
  }

  function dispose() {
    const cleanup = release
    active = undefined
    release = undefined
    cleanup?.()
  }

  return { requireRun, dispose, [Symbol.dispose]: dispose }
}

type ParseOperation = 'parse' | 'parseInline'

export function parserHandle<T>(
  run: (source: string, operation: ParseOperation) => T,
  release?: () => void
): Parser<T> {
  const { requireRun, ...lifetime } = ownExecution('Parser', run, release)

  function parse(source: string, operation: ParseOperation) {
    const execute = requireRun(operation)
    return execute(source, operation)
  }

  return Object.freeze({
    parse: (source: string) => parse(source, 'parse'),
    parseInline: (source: string) => parse(source, 'parseInline'),
    ...lifetime
  })
}

export function processorHandle<T>(
  run: (document: Document, checkOpen: () => void) => T,
  release?: () => void
): Processor<T> {
  const { requireRun, ...lifetime } = ownExecution('Processor', run, release)

  function process(input: Document) {
    const execute = requireRun('process')
    return execute(input, () => requireRun('process'))
  }

  return Object.freeze({ process, ...lifetime })
}
