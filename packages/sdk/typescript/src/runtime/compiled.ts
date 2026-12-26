import type { Document, DocumentLimits } from '@traq-flavored-markdown/core/spi'

import { operations } from '../generated/abi.js'
import { ParseReply } from './binary/reply.js'
import { MarkdownError, runOperation } from './errors.js'
import type { WasmProjection } from './native.js'
import { type Output, planOutput } from './output.js'
import { createSyntaxDocument } from './syntax.js'
import type { Transport } from './transport.js'
import type { Runtime, WasmExtension, WasmOperation } from './types.js'

export interface Parser<T> extends Disposable {
  parse(source: string): T
  parseInline(source: string): T
  dispose(): void
}

export interface CompiledGrammar extends Disposable {
  withOutput<T>(output: Output<T>): Parser<T>
  dispose(): void
}

interface Session {
  runtime: Runtime
  transport: Transport
  limits: Readonly<DocumentLimits>
  decodeConfiguration(value: unknown): void
  decodeDocument(value: unknown): Document
  requireExtensionExport(
    extension: Pick<WasmExtension, 'name' | 'id'>,
    operation: WasmOperation
  ): void
}

interface Results {
  values: unknown[]
  document?: Document | undefined
}

function preparedOperations(
  session: Session,
  native: WasmProjection<unknown>[]
) {
  const first = native[0]!
  const prepared = first.operations

  for (const job of native) {
    job.check?.()
    if (
      (job.runtime && job.runtime !== session.runtime) ||
      job.extension.name !== first.extension.name ||
      job.extension.id !== first.extension.id ||
      job.operations.prepareParser.export !== prepared.prepareParser.export ||
      job.operations.parsePrepared.export !== prepared.parsePrepared.export ||
      job.operations.dropParser.export !== prepared.dropParser.export
    ) {
      throw new MarkdownError({
        code: 'invalid_request',
        message: 'Incompatible prepared output'
      })
    }
  }

  session.requireExtensionExport(first.extension, prepared.prepareParser)
  session.requireExtensionExport(first.extension, prepared.parsePrepared)
  session.requireExtensionExport(first.extension, prepared.dropParser)
  return prepared
}

export function compileSession(session: Session): CompiledGrammar {
  const { runtime, transport, limits, decodeConfiguration, decodeDocument } =
    session
  let lastId = 0

  function withOutput<T>(output: Output<T>): Parser<T> {
    transport.checkOpen('withOutput')
    const plan = planOutput(output, runtime.schema)
    const { ast, syntax, native } = plan
    let closed = false

    function decode(value: unknown, source: string): Results {
      if (
        !(value instanceof ParseReply) ||
        Boolean(value.document) !== ast ||
        Boolean(value.syntax) !== syntax ||
        (native.length
          ? value.results?.length !== native.length
          : value.results !== undefined)
      ) {
        throw new TypeError('Malformed Wasm parse reply')
      }

      let document: Document | undefined
      if (value.document) {
        document = syntax
          ? createSyntaxDocument(
              value.document,
              runtime.schema,
              limits,
              value.syntax
            )
          : decodeDocument(value.document)
      }

      const values = native.map((job, index) =>
        job.decode(value.results![index], source)
      )
      return { values, document }
    }

    function prepare() {
      if (!native.length) return
      const ops = preparedOperations(session, native)
      const snapshot = runtime.snapshotConfiguration({
        ast,
        syntax,
        jobs: native.map(job => job.request)
      })

      const maxId = 0x7fffffff

      if (lastId === maxId) {
        throw new MarkdownError({
          code: 'resource_limit',
          resource: 'parser_ids',
          limit: maxId,
          actual: lastId + 1,
          message: 'Parser ID space exhausted'
        })
      }

      const id = ++lastId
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
