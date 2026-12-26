import {
  FlatInput,
  createDocument,
  documentLimits
} from '@traq-flavored-markdown/core/spi'
import type {
  DocumentSchema,
  NodeVariant
} from '@traq-flavored-markdown/core/spi'

import { abiExports, operations } from '../generated/abi.js'
import { compileSession } from './compiled.js'
import { MarkdownError, runOperation } from './errors.js'
import type { Grammar } from './grammar.js'
import { snapshotConfiguration as snapshotRequest } from './json.js'
import { checkConfiguration, createRequestCodecs } from './operation-codecs.js'
import { prepareProcessor } from './processor.js'
import { createTransport } from './transport.js'
import type {
  Runtime,
  RuntimeOptions,
  WasmExports,
  WasmExtension,
  WasmOperation,
  WasmSession
} from './types.js'
import { WasmInstance } from './wasm-instance.js'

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
  const extensions = new Map<string, { id: string; exports: WasmExports }>()
  let metadata: WasmInstance['metadata']

  try {
    const probe = new WasmInstance(compiled)
    metadata = probe.metadata
    if (
      options.expectedContractId !== undefined &&
      metadata.contractId !== options.expectedContractId
    ) {
      throw new MarkdownError({
        code: 'contract_mismatch',
        message: 'Wasm contract does not match the runtime bindings'
      })
    }

    const names = new Set<string>()

    for (const extension of options.extensions ?? []) {
      if (!extension.name || !extension.id || names.has(extension.name)) {
        throw new MarkdownError({
          code: 'invalid_request',
          message: 'Invalid or duplicate Wasm extension: ' + extension.name
        })
      }

      names.add(extension.name)
      if (metadata.extensions.get(extension.name) !== extension.id) continue

      const exports = structuredClone(extension.exports)
      probe.addExports(exports)
      extensions.set(extension.name, { id: extension.id, exports })
    }
  } catch (cause) {
    if (cause instanceof MarkdownError) throw cause

    throw new MarkdownError(
      { code: 'transport_error', message: 'Unable to inspect Wasm runtime' },
      undefined,
      cause
    )
  }

  const parserExports: WasmExports = Object.fromEntries([
    ...Object.entries(abiExports),
    ...[...extensions.values()].flatMap(({ exports }) =>
      Object.entries(exports)
    )
  ])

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

  const runtime: Runtime<V> = {
    schema,
    snapshotConfiguration,
    get capabilities() {
      return {
        catalog: structuredClone(metadata.catalog),
        limits: { ...metadata.limits },
        extensions: [...extensions.keys()]
      }
    },
    checkOpen(operation) {
      assertOpen(operation)
    },
    [Symbol.dispose]() {
      runtime.dispose()
    },
    supportsExtension: extension =>
      findExtensionExports(extension) !== undefined,

    openExtension(extension, configure, options) {
      return instantiate(
        assertOpen(configure.name),
        configure,
        options,
        requireExtensionExport(extension, configure)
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
        { runtime, validateDocument, requireExtensionExport },
        output
      )
    },

    dispose() {
      module = undefined

      for (const instance of instances) instance.dispose()
    }
  }

  return Object.freeze(runtime)

  function findExtensionExports({
    name,
    id
  }: Pick<WasmExtension, 'name' | 'id'>): WasmExports | undefined {
    const registered = extensions.get(name)
    return registered && registered.id === id ? registered.exports : undefined
  }

  function requireExtensionExport(
    extension: Pick<WasmExtension, 'name' | 'id'>,
    operation: WasmOperation
  ): WasmExports {
    const exports = findExtensionExports(extension)
    if (!exports) {
      throw new MarkdownError(
        {
          code: 'contract_mismatch',
          message: 'Wasm extension is unavailable: ' + extension.name
        },
        operation.name
      )
    }

    if (!Object.hasOwn(exports, operation.export)) {
      throw new MarkdownError(
        {
          code: 'invalid_request',
          message:
            'Wasm export is outside the extension contract: ' + operation.export
        },
        operation.name
      )
    }

    return exports
  }

  function openGrammar(grammar: Grammar) {
    if (!grammar || typeof grammar.configuration !== 'function') {
      throw new TypeError('Expected a Grammar')
    }

    const module = assertOpen('compile')
    const configuration = grammar.configuration()

    return runOperation('compile', () =>
      instantiate(
        module,
        operations.configureGrammar,
        configuration,
        parserExports
      )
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
    module: WebAssembly.Module,
    operation: WasmOperation<'json'> & { readonly params: readonly [] },
    options: unknown,
    exports: WasmExports
  ) {
    const snapshot = snapshotConfiguration(options)
    const instance = createTransport(
      module,
      encode,
      metadata,
      exports,
      closed => instances.delete(closed),
      session => session.call(operation, snapshot, decodeConfiguration)
    )

    try {
      instance.call(operation, snapshot, decodeConfiguration)
    } catch (error) {
      instance.dispose()
      throw error
    }

    instances.add(instance)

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
