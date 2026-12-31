import {
  type DocumentSchema,
  type NodeVariant,
  documentLimits
} from '@traq-flavored-markdown/core'
import { FlatInput, createDocument } from '@traq-flavored-markdown/core/spi'

import { operations } from '../generated/abi.js'
import { compileSession } from './compiled.js'
import { inspectRuntime } from './contract.js'
import { MarkdownError, runOperation } from './errors.js'
import { ExecutionScope } from './execution.js'
import type { Grammar } from './grammar.js'
import { snapshotConfiguration as snapshotRequest } from './json.js'
import { checkConfiguration, createRequestCodecs } from './operation-codecs.js'
import { type OpenExtensionTransport, prepareProcessor } from './processor.js'
import { createTransport, extensionSession } from './transport.js'
import type {
  RuntimeImplementation,
  RuntimeOptions,
  WasmExports,
  WasmOperation,
  WasmSession
} from './types.js'

type RuntimeResources = ReturnType<typeof createRequestCodecs> & {
  module: WebAssembly.Module
}

/** Compile once; each configured session owns an independent Wasm instance. */
export async function createRuntime<V extends NodeVariant>(
  bytes: Uint8Array | WebAssembly.Module,
  schema: DocumentSchema<V>,
  options: RuntimeOptions = {}
): Promise<RuntimeImplementation<V>> {
  const compiled =
    bytes instanceof WebAssembly.Module ? bytes : await compileRuntime(bytes)

  const hostProcessors = new ExecutionScope()
  const instances = new Set<WasmSession>()
  const {
    metadata,
    sessionExports,
    extensionNames,
    supportsExtension,
    requireExtensionExport
  } = inspectRuntime(compiled, options)

  const { sourceBytes, nodes, depth } = metadata.limits

  // Host schemas may preserve unknown nodes. The TFMB codec enforces the negotiated payload limit.
  const snapshotLimits = {
    sourceBytes,
    nodes,
    depth,
    payloadBytes: documentLimits.payloadBytes
  }

  let resources: RuntimeResources | undefined = {
    module: compiled,
    ...createRequestCodecs(schema, metadata, snapshotLimits)
  }

  const decodeConfiguration = (value: unknown) =>
    checkConfiguration(value, metadata.contractId)

  const openExtensionTransport: OpenExtensionTransport = (
    extension,
    configure,
    options
  ) => {
    requireResources(configure.name)

    return instantiate(
      configure,
      options,
      requireExtensionExport(extension, configure)
    )
  }

  const runtime: RuntimeImplementation<V> = {
    schema,
    get capabilities() {
      return {
        catalog: structuredClone(metadata.catalog),
        limits: { ...metadata.limits },
        extensions: [...extensionNames]
      }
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
        schema,
        snapshotConfiguration,
        transport: openGrammar(grammar),
        limits: snapshotLimits,
        decodeConfiguration,
        decodeDocument,
        requireExtensionExport
      })
    },

    prepare(output) {
      const { validateDocument } = requireResources('prepare')

      return prepareProcessor(
        {
          schema,
          hostProcessors,
          validateDocument,
          requireExtensionExport,
          openExtensionTransport
        },
        output
      )
    },

    dispose() {
      resources = undefined
      hostProcessors.dispose()

      for (const instance of instances) instance.dispose()
    }
  }

  return Object.freeze(runtime)

  function openGrammar(grammar: Grammar) {
    if (!grammar || typeof grammar.configuration !== 'function') {
      throw new TypeError('Expected a Grammar')
    }

    requireResources('compile')
    const configuration = grammar.configuration()

    return runOperation('compile', () =>
      instantiate(operations.configureGrammar, configuration, sessionExports)
    )
  }

  function decodeDocument(value: unknown) {
    if (!isDocument(value)) throw new TypeError('Malformed Wasm document')
    return createDocument({ schema, input: value, limits: snapshotLimits })
  }

  function requireResources(operation: string): RuntimeResources {
    if (!resources) {
      throw new MarkdownError(
        { code: 'disposed', message: 'Runtime is disposed' },
        operation
      )
    }

    return resources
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
    const { module, encode } = requireResources(operation.name)
    const instance = createTransport({
      module,
      encode,
      metadata,
      exports,
      onDispose: closed => instances.delete(closed),
      restore: session => session.call(operation, snapshot, decodeConfiguration)
    })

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
      'compileRuntime',
      cause
    )
  }
}
