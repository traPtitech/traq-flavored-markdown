import type { Document, DocumentLimits } from '@traq-flavored-markdown/core'
import type { FlatInput } from '@traq-flavored-markdown/core/spi'

import { operations, parseModes } from '../generated/abi.js'
import { documentModes } from '../generated/projection.js'
import type { CompiledGrammar, Output, Parser } from './api.js'
import { MarkdownError, runOperation } from './errors.js'
import type { OutputSession, ProjectionReply } from './native.js'
import { planOutput } from './output-plan.js'
import { createSyntaxDocument } from './syntax.js'
import type { Transport } from './transport.js'

type ParseMode = (typeof parseModes)[keyof typeof parseModes]

interface Session extends OutputSession {
  snapshotConfiguration(options: unknown): unknown
  transport: Transport
  limits: Readonly<DocumentLimits>
  decodeConfiguration(value: unknown): void
  decodeDocument(value: unknown): Document
}

export function compileSession(session: Session): CompiledGrammar {
  const { schema, transport, limits, decodeConfiguration, decodeDocument } =
    session
  let lastParserId = 0

  function withOutput<T>(output: Output<T>): Parser<T> {
    transport.checkOpen('withOutput')
    const plan = planOutput(output, schema)
    const { document } = plan
    const ast = document !== 'omit'
    const syntax = document === 'withSyntax'
    let closed = false

    const requested = ast
      ? {
          syntax,
          decode: (input: FlatInput, records: unknown) =>
            syntax
              ? createSyntaxDocument(input, schema, limits, records)
              : decodeDocument(input)
        }
      : undefined

    const readReply = (value: unknown) => plan.read(value, requested)

    function prepare() {
      const batch = plan.prepare(session, 'parser')
      if (!batch) return

      const { operations: ops, jobs } = batch
      const snapshot = session.snapshotConfiguration({
        document: documentModes[document],
        jobs
      })

      const maxParserId = 0x7fffffff

      if (lastParserId === maxParserId) {
        throw new MarkdownError({
          code: 'resource_limit',
          resource: 'parser_ids',
          limit: maxParserId,
          actual: lastParserId + 1,
          message: 'Parser ID space exhausted'
        })
      }

      const id = ++lastParserId
      const restore = () =>
        transport.call(ops.prepareParser, snapshot, decodeConfiguration, id)
      restore()

      return {
        parse(source: string, mode: ParseMode) {
          const invoke = () =>
            transport.call(ops.parsePrepared, source, readReply, id, mode)
          try {
            return invoke()
          } catch (error) {
            if (
              !(error instanceof MarkdownError) ||
              error.code !== 'not_configured'
            ) {
              throw error
            }

            restore()
            return invoke()
          }
        },
        dispose() {
          if (transport.active) {
            transport.call(ops.dropParser, '', decodeConfiguration, id)
          }
        }
      }
    }

    const prepared = runOperation('withOutput', prepare)

    function read(source: string, mode: ParseMode): ProjectionReply {
      if (prepared) return prepared.parse(source, mode)
      if (syntax) {
        return transport.call(
          operations.parseWithSyntax,
          source,
          readReply,
          mode
        )
      }

      return {
        parts: [],
        document: transport.call(operations.parse, source, decodeDocument, mode)
      }
    }

    function parse(source: string, mode: ParseMode) {
      const operation = mode === parseModes.document ? 'parse' : 'parseInline'

      if (closed) {
        throw new MarkdownError(
          {
            code: 'disposed',
            message: 'Parser is disposed'
          },
          operation
        )
      }

      const result = runOperation(operation, () => read(source, mode))

      return plan.finish(operation, source, result)
    }

    function dispose() {
      if (closed) return
      closed = true
      prepared?.dispose()
    }

    return Object.freeze({
      parse: (source: string) => parse(source, parseModes.document),
      parseInline: (source: string) => parse(source, parseModes.inline),
      dispose,
      [Symbol.dispose]: dispose
    })
  }

  return Object.freeze({
    withOutput,
    dispose: transport.dispose,
    [Symbol.dispose]: transport.dispose
  })
}
