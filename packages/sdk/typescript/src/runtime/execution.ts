import type { Document } from '@traq-flavored-markdown/core'

import type { CompiledGrammar, Parser, Processor } from './api.js'
import { MarkdownError } from './errors.js'

const creationOperations = {
  Grammar: 'compile',
  Parser: 'withOutput',
  Processor: 'prepare'
} as const

interface Execution<Run> {
  run: Run
  release: (() => void) | undefined
}

// Only live handles keep their plans reachable. Closing the owner drops all plans at once.
export class ExecutionScope {
  #plans: WeakMap<object, Execution<unknown>> | undefined = new WeakMap()

  dispose() {
    this.#plans = undefined
  }

  own<Run>(
    name: keyof typeof creationOperations,
    run: Run,
    release?: () => void
  ) {
    if (!this.#plans) {
      throw new MarkdownError(
        { code: 'disposed', message: name + ' owner is disposed' },
        creationOperations[name]
      )
    }

    const key = {}
    this.#plans.set(key, { run, release })

    const requireRun = (operation: string): Run => {
      const plan = this.#plans?.get(key)
      if (!plan) {
        throw new MarkdownError(
          { code: 'disposed', message: name + ' is disposed' },
          operation
        )
      }

      // This key is private to the handle that registered Run.
      return plan.run as Run
    }

    const dispose = () => {
      const plan = this.#plans?.get(key)
      this.#plans?.delete(key)
      plan?.release?.()
    }

    return { requireRun, dispose, [Symbol.dispose]: dispose }
  }
}

export function grammarHandle(
  scope: ExecutionScope,
  withOutput: CompiledGrammar['withOutput'],
  release: () => void
): CompiledGrammar {
  const { requireRun, ...lifetime } = scope.own('Grammar', withOutput, release)

  return Object.freeze<CompiledGrammar>({
    withOutput: output => requireRun('withOutput')(output),
    ...lifetime
  })
}

type ParseOperation = 'parse' | 'parseInline'

export function parserHandle<T>(
  scope: ExecutionScope,
  run: (source: string, operation: ParseOperation) => T,
  release?: () => void
): Parser<T> {
  const { requireRun, ...lifetime } = scope.own('Parser', run, release)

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
  scope: ExecutionScope,
  run: (document: Document, checkOpen: () => void) => T,
  release?: () => void
): Processor<T> {
  const { requireRun, ...lifetime } = scope.own('Processor', run, release)

  function process(input: Document) {
    const execute = requireRun('process')
    return execute(input, () => requireRun('process'))
  }

  return Object.freeze({ process, ...lifetime })
}
