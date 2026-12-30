import { DocumentValidationError } from '@traq-flavored-markdown/core'
import { utf8ByteLength } from '@traq-flavored-markdown/core/validation'

import { MarkdownError, decodeOwned } from './errors.js'
import { ExecutionScope } from './execution.js'
import { type createRequestCodecs, decodeReply } from './operation-codecs.js'
import type {
  WasmArguments,
  WasmExports,
  WasmOperation,
  WasmRequest,
  WasmSession
} from './types.js'
import { type RuntimeMetadata, WasmInstance } from './wasm-instance.js'

export type Transport = WasmSession & {
  readonly active: boolean
  readonly executions: ExecutionScope
}

export function extensionSession(transport: WasmSession): WasmSession {
  const session: WasmSession = {
    checkOpen: transport.checkOpen,
    dispose: transport.dispose,
    call(operation, input, decode, ...params) {
      const value = transport.call(operation, input, reply => reply, ...params)
      return decodeOwned(operation.name, () => decode(value))
    }
  }

  return Object.freeze(session)
}

interface TransportOptions {
  module: WebAssembly.Module
  encode: ReturnType<typeof createRequestCodecs>['encode']
  metadata: RuntimeMetadata
  exports: WasmExports
  onDispose(transport: WasmSession): void
  restore(transport: WasmSession): void
}

/** Request failures preserve the instance. Traps discard its Wasm state. */
export function createTransport(options: TransportOptions): Transport {
  let session: TransportOptions | undefined = options
  let wasm: WasmInstance | undefined

  try {
    wasm = new WasmInstance(options.module, options.metadata, options.exports)
  } catch (cause) {
    if (cause instanceof MarkdownError) throw cause

    throw new MarkdownError(
      {
        code: 'transport_error',
        message: 'Unable to instantiate Wasm transport'
      },
      undefined,
      cause
    )
  }

  const transport: Transport = Object.freeze({
    executions: new ExecutionScope(),
    checkOpen(operation: string) {
      requireSession(operation)
    },
    call,
    dispose,
    get active() {
      return wasm !== undefined
    }
  })
  return transport

  function dispose() {
    if (!session) return

    const { onDispose } = session
    session = undefined
    transport.executions.dispose()
    wasm = undefined
    onDispose(transport)
  }

  function requireInstance(operation: string): WasmInstance {
    const { module, metadata, exports, restore } = requireSession(operation)

    if (!wasm) {
      wasm = new WasmInstance(module, metadata, exports)

      try {
        restore(transport)
      } catch (cause) {
        wasm = undefined
        throw cause
      }
    }

    return wasm
  }

  function requireSession(operation: string): TransportOptions {
    if (!session) {
      throw new MarkdownError(
        { code: 'disposed', message: 'Instance is disposed' },
        operation
      )
    }

    return session
  }

  function call<Op extends WasmOperation, Result>(
    descriptor: Op,
    input: WasmRequest<Op['input']>,
    decode: (value: unknown) => Result,
    ...params: WasmArguments<Op['params']>
  ): Result {
    const operation = descriptor.name
    const { encode, metadata, exports } = requireSession(operation)

    const signature = Object.hasOwn(exports, descriptor.export)
      ? exports[descriptor.export]
      : undefined

    if (!signature || signature.params.length !== descriptor.params.length) {
      throw new MarkdownError(
        {
          code: 'invalid_request',
          message: 'Operation export is outside the session contract'
        },
        operation
      )
    }

    const source = checkedInput(operation, () =>
      encode(descriptor.input, input)
    )

    const { inputBytes, sourceBytes } = metadata.limits
    const sourceInput = descriptor.input === 'text' && sourceBytes <= inputBytes
    const byteLength =
      typeof source === 'string'
        ? checkInputBytes(
            source,
            operation,
            sourceInput ? sourceBytes : inputBytes,
            sourceInput ? 'source_bytes' : 'input_bytes'
          )
        : source.length

    if (
      params.length !== descriptor.params.length ||
      params.some(
        value =>
          !Number.isInteger(value) || value < -0x80000000 || value > 0x7fffffff
      )
    ) {
      throw new MarkdownError(
        { code: 'invalid_request', message: 'Invalid operation arguments' },
        operation
      )
    }

    // Input validation can run application code that disposes the session.
    const instance = requireInstance(operation)
    let reply: ReturnType<typeof decodeReply<Result>>

    try {
      reply = decodeReply(
        instance.call(
          descriptor.export,
          source,
          byteLength,
          params,
          descriptor.input === 'text' && typeof source === 'string'
            ? source
            : undefined
        ),
        decode
      )
    } catch (cause) {
      if (cause instanceof WebAssembly.RuntimeError) wasm = undefined
      else dispose()

      if (
        cause instanceof MarkdownError &&
        cause.code === 'contract_mismatch'
      ) {
        throw cause.withOperation(operation)
      }

      throw new MarkdownError(
        { code: 'transport_error', message: 'Wasm transport failed' },
        operation,
        cause
      )
    }

    if ('error' in reply) throw new MarkdownError(reply.error, operation)
    return reply.ok
  }
}

export function checkedInput<T>(operation: string, read: () => T): T {
  try {
    return read()
  } catch (cause) {
    if (cause instanceof MarkdownError) throw cause.withOperation(operation)

    if (cause instanceof DocumentValidationError) {
      const location = {
        path: cause.path,
        span: cause.span,
        nodePath: cause.nodePath,
        message: cause.message
      }

      throw new MarkdownError(
        cause.resource && cause.limit !== undefined
          ? {
              ...location,
              code: 'resource_limit',
              limit: cause.limit,
              actual: cause.actual,
              resource: cause.resource
            }
          : { ...location, code: 'invalid_document' },
        operation,
        cause
      )
    }

    throw new MarkdownError(
      { code: 'invalid_request', message: 'Invalid request input' },
      operation,
      cause
    )
  }
}

export function checkInputBytes(
  source: string,
  operation: string,
  byteLimit: number,
  resource: 'source_bytes' | 'input_bytes'
): number {
  if (source.length > byteLimit) {
    throw new MarkdownError(
      {
        code: 'resource_limit',
        resource,
        limit: byteLimit,
        message: resource + ' limit exceeded'
      },
      operation
    )
  }

  let byteLength: number

  try {
    byteLength = utf8ByteLength(source)
  } catch (cause) {
    throw new MarkdownError(
      {
        code: 'invalid_utf8',
        message: 'Source contains an unpaired surrogate'
      },
      operation,
      cause
    )
  }

  if (byteLength > byteLimit) {
    throw new MarkdownError(
      {
        code: 'resource_limit',
        resource,
        limit: byteLimit,
        actual: byteLength,
        message: resource + ' limit exceeded'
      },
      operation
    )
  }

  return byteLength
}
