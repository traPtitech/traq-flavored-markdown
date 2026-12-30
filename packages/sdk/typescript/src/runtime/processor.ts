import type { Document } from '@traq-flavored-markdown/core'

import type { Output, Processor } from './api.js'
import { MarkdownError, runOperation } from './errors.js'
import type { OutputSession } from './native.js'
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

  function openNativeProcessor() {
    const batch = plan.prepare(session, 'processor')
    if (!batch) return

    const { extension, operations, jobs } = batch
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
          value => plan.read(value).parts
        )
      },
      dispose: transport.dispose
    }
  }

  const nativeProcessor = runOperation('prepare', openNativeProcessor)
  let closed = false

  function checkOpen() {
    if (closed) {
      throw new MarkdownError(
        { code: 'disposed', message: 'Processor is disposed' },
        'process'
      )
    }

    checkRuntimeOpen('process')
    nativeProcessor?.checkOpen('process')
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

    const parts = nativeProcessor
      ? runOperation('process', () => nativeProcessor.process(document))
      : []

    return plan.finish('process', document.source.text, { parts, document })
  }

  function dispose() {
    if (closed) return
    closed = true
    nativeProcessor?.dispose()
  }

  return Object.freeze({ process, dispose, [Symbol.dispose]: dispose })
}
