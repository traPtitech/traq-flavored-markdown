import { type Document, hasSyntax } from '@traq-flavored-markdown/core/spi'

import { MarkdownError, runOperation } from './errors.js'
import { type OutputSession, decodeProjections, prepareJobs } from './native.js'
import { type Output, planOutput } from './output.js'
import { checkedInput } from './transport.js'

export interface Processor<T> extends Disposable {
  process(document: Document): T
  dispose(): void
}

interface Session extends OutputSession {
  validateDocument(input: unknown): Document
}

export function prepareProcessor<T>(
  session: Session,
  output: Output<T>
): Processor<T> {
  const { runtime, validateDocument } = session
  runtime.checkOpen('prepare')
  const plan = planOutput(output, runtime.schema)
  const { syntax, native } = plan

  function prepare() {
    if (!native.length) return

    const { extension, operations, jobs } = prepareJobs(session, native, [
      'configureProcessor',
      'process'
    ])
    const transport = runtime.openExtension(
      extension,
      operations.configureProcessor,
      {
        ast: false,
        syntax: false,
        jobs
      }
    )

    return {
      checkOpen: transport.checkOpen,
      process(document: Document) {
        return transport.call(
          operations.process,
          document,
          value => decodeProjections(value, document.source.text, native).values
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
    const document = checkedInput('process', () => validateDocument(input))

    if (syntax && !hasSyntax(document)) {
      throw new MarkdownError(
        {
          code: 'missing_syntax',
          message: 'Output requires a document with syntax'
        },
        'process'
      )
    }

    // A schema validator can dispose a host-only processor too.
    checkOpen()
    const values = runOperation(
      'process',
      () => prepared?.process(document) ?? []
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
