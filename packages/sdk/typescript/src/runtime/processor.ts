import type { Document } from '@traq-flavored-markdown/core'

import type { Output, Processor } from './api.js'
import { runOperation } from './errors.js'
import { type ExecutionScope, processorHandle } from './execution.js'
import type { OutputSession } from './native.js'
import { planOutput } from './output-plan.js'
import { requireSyntax } from './syntax.js'
import { type Transport, checkedInput } from './transport.js'
import type { RuntimeImplementation } from './types.js'

export type OpenExtensionTransport = (
  ...args: Parameters<RuntimeImplementation['openExtension']>
) => Transport

interface Session extends OutputSession {
  hostProcessors: ExecutionScope
  openExtensionTransport: OpenExtensionTransport
  validateDocument(input: unknown): Document
}

export function prepareProcessor<T>(
  session: Session,
  output: Output<T>
): Processor<T> {
  const { hostProcessors, schema, validateDocument } = session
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
      executions: transport.executions,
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

  return processorHandle(
    nativeProcessor?.executions ?? hostProcessors,
    (input, checkActive) => {
      const document = checkedInput('process', () => {
        const validated = validateDocument(input)
        if (plan.document === 'withSyntax') requireSyntax(validated)
        return validated
      })

      // A schema validator can dispose a host-only processor too.
      checkActive()

      const parts = nativeProcessor
        ? runOperation('process', () => nativeProcessor.process(document))
        : []

      return plan.finish('process', document.source.text, { parts, document })
    },
    nativeProcessor?.dispose
  )
}
