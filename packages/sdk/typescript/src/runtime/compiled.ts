import type {
  Document,
  DocumentLimits,
  FlatInput
} from '@traq-flavored-markdown/core/spi'

import { operations } from '../generated/abi.js'
import { MarkdownError, runOperation } from './errors.js'
import {
  type OutputSession,
  type Results,
  decodeProjections,
  prepareJobs
} from './native.js'
import { type Output, planOutput } from './output.js'
import { createSyntaxDocument } from './syntax.js'
import type { Transport } from './transport.js'

export interface Parser<T> extends Disposable {
  parse(source: string): T
  parseInline(source: string): T
  dispose(): void
}

export interface CompiledGrammar extends Disposable {
  withOutput<T>(output: Output<T>): Parser<T>
  dispose(): void
}

interface Session extends OutputSession {
  transport: Transport
  limits: Readonly<DocumentLimits>
  decodeConfiguration(value: unknown): void
  decodeDocument(value: unknown): Document
}

export function compileSession(session: Session): CompiledGrammar {
  const { runtime, transport, limits, decodeConfiguration, decodeDocument } =
    session
  let lastParserId = 0

  function withOutput<T>(output: Output<T>): Parser<T> {
    transport.checkOpen('withOutput')
    const plan = planOutput(output, runtime.schema)
    const { document, native } = plan
    const ast = document !== 'omit'
    const syntax = document === 'withSyntax'
    let closed = false

    const requested = ast
      ? {
          syntax,
          decode: (input: FlatInput, records: unknown) =>
            syntax
              ? createSyntaxDocument(input, runtime.schema, limits, records)
              : decodeDocument(input)
        }
      : undefined

    const decode = (value: unknown, source: string) =>
      decodeProjections(value, source, native, requested)

    function prepare() {
      if (!native.length) return

      const { operations: ops, jobs } = prepareJobs(session, native, [
        'prepareParser',
        'parsePrepared',
        'dropParser'
      ])
      const snapshot = runtime.snapshotConfiguration({ ast, syntax, jobs })

      const maxId = 0x7fffffff

      if (lastParserId === maxId) {
        throw new MarkdownError({
          code: 'resource_limit',
          resource: 'parser_ids',
          limit: maxId,
          actual: lastParserId + 1,
          message: 'Parser ID space exhausted'
        })
      }

      const id = ++lastParserId
      const restore = () =>
        transport.call(ops.prepareParser, snapshot, decodeConfiguration, id)
      restore()

      return {
        parse(source: string, mode: number) {
          const invoke = () =>
            transport.call(
              ops.parsePrepared,
              source,
              value => decode(value, source),
              id,
              mode
            )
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

    function read(source: string, mode: number): Results {
      if (prepared) return prepared.parse(source, mode)
      if (syntax) {
        return transport.call(
          operations.parseWithSyntax,
          source,
          value => decode(value, source),
          mode
        )
      }

      return {
        values: [],
        document: transport.call(operations.parse, source, decodeDocument, mode)
      }
    }

    function parse(source: string, mode: number) {
      const operation = mode === 0 ? 'parse' : 'parseInline'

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

      // Host code can reenter or dispose the session after the reply is owned.
      return plan.finish(result.values, result.document)
    }

    function dispose() {
      if (closed) return
      closed = true
      prepared?.dispose()
    }

    return Object.freeze({
      parse: (source: string) => parse(source, 0),
      parseInline: (source: string) => parse(source, 1),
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
