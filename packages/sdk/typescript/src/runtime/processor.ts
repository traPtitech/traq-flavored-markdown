import type { Document } from '@traq-flavored-markdown/core'

import type { Output, Processor } from './api.js'
import { MarkdownError, runOperation } from './errors.js'
import {
  type OutputSession,
  decodeProjections,
  prepareJobs,
  readProjections
} from './native.js'
import { planOutput } from './output-plan.js'
import { requireSyntax } from './syntax.js'
import { checkedInput } from './transport.js'
import type { RuntimeImplementation } from './types.js'

interface Session extends OutputSession {
  checkRuntimeOpen(operation: string): void
  openExtensionTransport: RuntimeImplementation['openExtension']
  validateDocument(input: unknown): Document
}

export function prepareProcessor<T>(
  session: Session,
  output: Output<T>
): Processor<T> {
  const { checkRuntimeOpen, schema, validateDocument } = session
  checkRuntimeOpen('prepare')
  const plan = planOutput(output, schema)
  const { native } = plan

  function prepare() {
    if (!native.length) return

    const { extension, operations, jobs } = prepareJobs(session, native, [
      'configureProcessor',
      'process'
    ])
    const transport = session.openExtensionTransport(
      extension,
      operations.configureProcessor,
      { jobs }
    )

    return {
      checkOpen: transport.checkOpen,
      process(document: Document) {
        return transport.call(
          operations.process,
          document,
          value => readProjections(value, native.length).parts
        )
      },
      dispose: transport.dispose
    }
  }

  const prepared = runOperation('prepare', prepare)
  let closed = false

  function checkOpen() {
    if (closed) {
      throw new MarkdownError(
        { code: 'disposed', message: 'Processor is disposed' },
        'process'
      )
    }

    checkRuntimeOpen('process')
    prepared?.checkOpen('process')
  }

  function process(input: Document): T {
    checkOpen()

    const document = checkedInput('process', () => {
      const validated = validateDocument(input)
      if (plan.document === 'withSyntax') requireSyntax(validated)
      return validated
    })

    // A schema validator can dispose a host-only processor too.
    checkOpen()
    if (!prepared) return plan.finish([], document)

    const parts = runOperation('process', () => prepared.process(document))
    const values = decodeProjections(
      'process',
      document.source.text,
      native,
      parts
    )

    return plan.finish(values, document)
  }

  function dispose() {
    if (closed) return
    closed = true
    prepared?.dispose()
  }

  return Object.freeze({ process, dispose, [Symbol.dispose]: dispose })
}
