import type { Document } from '@traq-flavored-markdown/core/spi'

import { MarkdownError, runOperation } from './errors.js'
import {
  type OutputSession,
  decodeProjections,
  prepareJobs,
  readProjections
} from './native.js'
import { type Output, planOutput } from './output.js'
import { requireSyntax } from './syntax.js'
import { checkedInput } from './transport.js'

export interface Processor<T> extends Disposable {
  process(document: Document): T
  dispose(): void
}

interface Session extends OutputSession {
  openExtensionTransport: OutputSession['runtime']['openExtension']
  validateDocument(input: unknown): Document
}

export function prepareProcessor<T>(
  session: Session,
  output: Output<T>
): Processor<T> {
  const { runtime, validateDocument } = session
  runtime.checkOpen('prepare')
  const plan = planOutput(output, runtime.schema)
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

    runtime.checkOpen('process')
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
