import {
  FlatInput,
  createDocument,
  documentLimits
} from '@traq-flavored-markdown/core/spi'
import type {
  DocumentSchema,
  NodeVariant
} from '@traq-flavored-markdown/core/spi'

import { operations } from '../generated/abi.js'
import { compileSession } from './compiled.js'
import { inspectRuntime } from './contract.js'
import { MarkdownError, runOperation } from './errors.js'
import type { Grammar } from './grammar.js'
import { snapshotConfiguration as snapshotRequest } from './json.js'
import { checkConfiguration, createRequestCodecs } from './operation-codecs.js'
import { prepareProcessor } from './processor.js'
import { createTransport, extensionSession } from './transport.js'
import type {
  Runtime,
  RuntimeOptions,
  WasmExports,
  WasmOperation,
  WasmSession
} from './types.js'

/** Compile once; each configured session owns an independent Wasm instance. */
export async function createRuntime<V extends NodeVariant>(
  bytes: Uint8Array | WebAssembly.Module,
  schema: DocumentSchema<V>,
  options: RuntimeOptions = {}
): Promise<Runtime<V>> {
  const compiled =
    bytes instanceof WebAssembly.Module ? bytes : await compileRuntime(bytes)
  let module: WebAssembly.Module | undefined = compiled

  const instances = new Set<WasmSession>()
  const {
    metadata,
    sessionExports,
    extensionNames,
    supportsExtension,
    requireExtensionExport
  } = inspectRuntime(compiled, options)

  const { sourceBytes, nodes, depth } = metadata.limits

  // Only the TFMB layout distinguishes dynamic strings from fixed tags and enum names.
  const snapshotLimits = {
    sourceBytes,
    nodes,
    depth,
    payloadBytes: documentLimits.payloadBytes
  }

  const { encode, validateDocument } = createRequestCodecs(
    schema,
    metadata,
    snapshotLimits
  )
  const decodeConfiguration = (value: unknown) =>
    checkConfiguration(value, metadata.contractId)

  const openExtensionTransport: Runtime<V>['openExtension'] = (
    extension,
    configure,
    options
  ) => {
    assertOpen(configure.name)

    return instantiate(
      configure,
      options,
      requireExtensionExport(extension, configure)
    )
  }

  const runtime: Runtime<V> = {
    schema,
    snapshotConfiguration,
    get capabilities() {
      return {
        catalog: structuredClone(metadata.catalog),
        limits: { ...metadata.limits },
        extensions: [...extensionNames]
      }
    },
    checkOpen(operation) {
      assertOpen(operation)
    },
    [Symbol.dispose]() {
      runtime.dispose()
    },
    supportsExtension,

    openExtension(extension, configure, options) {
      return extensionSession(
        openExtensionTransport(extension, configure, options)
      )
    },

    compile(grammar) {
      return compileSession({
        runtime,
        transport: openGrammar(grammar),
        limits: snapshotLimits,
        decodeConfiguration,
        decodeDocument,
        requireExtensionExport
      })
    },

    prepare(output) {
      return prepareProcessor(
        {
          runtime,
          validateDocument,
          requireExtensionExport,
          openExtensionTransport
        },
        output
      )
    },

    dispose() {
      module = undefined

      for (const instance of instances) instance.dispose()
    }
  }

  return Object.freeze(runtime)

  function openGrammar(grammar: Grammar) {
    if (!grammar || typeof grammar.configuration !== 'function') {
      throw new TypeError('Expected a Grammar')
    }

    assertOpen('compile')
    const configuration = grammar.configuration()

    return runOperation('compile', () =>
      instantiate(operations.configureGrammar, configuration, sessionExports)
    )
  }

  function decodeDocument(value: unknown) {
    if (!isDocument(value)) throw new TypeError('Malformed Wasm document')
    return createDocument({ schema, input: value, limits: snapshotLimits })
  }

  function assertOpen(operation: string): WebAssembly.Module {
    if (!module) {
      throw new MarkdownError(
        { code: 'disposed', message: 'Runtime is disposed' },
        operation
      )
    }

    return module
  }

  function snapshotConfiguration(options: unknown): unknown {
    return snapshotRequest(options, metadata.limits.inputBytes)
  }

  function instantiate(
    operation: WasmOperation<'json'> & { readonly params: readonly [] },
    options: unknown,
    exports: WasmExports
  ) {
    const snapshot = snapshotConfiguration(options)

    // Reading caller-owned settings can dispose the runtime.
    const instance = createTransport(
      assertOpen(operation.name),
      encode,
      metadata,
      exports,
      closed => instances.delete(closed),
      session => session.call(operation, snapshot, decodeConfiguration)
    )

    instances.add(instance)

    try {
      instance.call(operation, snapshot, decodeConfiguration)
    } catch (error) {
      instance.dispose()
      throw error
    }

    return instance
  }
}

function isDocument(value: unknown): value is FlatInput {
  return value instanceof FlatInput
}

export async function compileRuntime(
  bytes: Uint8Array
): Promise<WebAssembly.Module> {
  try {
    return await WebAssembly.compile(new Uint8Array(bytes).buffer)
  } catch (cause) {
    throw new MarkdownError(
      { code: 'transport_error', message: 'Unable to compile Wasm' },
      undefined,
      cause
    )
  }
}
