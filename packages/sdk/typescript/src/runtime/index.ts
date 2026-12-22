import { FlatInput, documentLimits } from '@traq-flavored-markdown/core/spi'
import type {
  DocumentSchema,
  NodeVariant
} from '@traq-flavored-markdown/core/spi'

import { abiExports, operations } from '../generated/abi.js'
import type { GrammarConfiguration } from '../generated/protocol.js'
import { ParseReply } from './binary/reply.js'
import { MarkdownError } from './errors.js'
import { encodeRequest } from './json.js'
import { checkConfiguration, createRequestEncoder } from './operation-codecs.js'
import { type ParserSession, processSource } from './process.js'
import { bindSyntax } from './syntax.js'
import { createTransport } from './transport.js'
import type {
  Outputs,
  Parser,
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

  const encode = createRequestEncoder(schema, metadata, snapshotLimits)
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

    createParser(grammar) {
      if (!grammar || typeof grammar.configuration !== 'function') {
        throw new TypeError('Expected a Grammar')
      }
      return parser(grammar.configuration())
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

  function parser(configuration: GrammarConfiguration): Parser<V> {
    const instance = instantiate(
      assertOpen(operations.configureGrammar.name),
      operations.configureGrammar,
      configuration,
      parserExports
    )

    const session: ParserSession<V> = {
      runtime,
      sourceBytes: metadata.limits.sourceBytes,
      parse(source, mode) {
        return instance.call(operations.parse, source, decodeDocument, mode)
      },
      project({ extension, operation }, request, decode, mode) {
        requireExtensionExport(extension, operation)
        return instance.call(operation, request, decode, mode)
      },
      decodeDocument
    }

    return Object.freeze({
      parse: (source: string) => session.parse(source, 0),
      parseInline: (source: string) => session.parse(source, 1),
      process: <O extends Outputs<V>>(source: string, outputs: O) =>
        processSource(session, source, 0, outputs),
      processInline: <O extends Outputs<V>>(source: string, outputs: O) =>
        processSource(session, source, 1, outputs),
      [Symbol.dispose]: instance.dispose,
      parseWithSyntax: (source: string) =>
        instance.call(operations.parseWithSyntax, source, decodeSyntax, 0),
      parseInlineWithSyntax: (source: string) =>
        instance.call(operations.parseWithSyntax, source, decodeSyntax, 1),
      dispose: instance.dispose
    })
  }

  function decodeDocument(value: unknown) {
    if (!isDocument(value)) throw new TypeError('Malformed Wasm document')
    return schema.createDocument(value, { limits: snapshotLimits })
  }

  function decodeSyntax(value: unknown) {
    if (
      !(value instanceof ParseReply) ||
      !value.document ||
      !value.syntax ||
      value.results
    ) {
      throw new TypeError('Malformed Wasm syntax result')
    }

    return bindSyntax(
      schema.createDocument(value.document, { limits: snapshotLimits }),
      value.syntax
    )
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
    // Recovery must replay the same wire data without reading host accessors.
    return JSON.parse(encodeRequest(options, metadata.limits.inputBytes))
  }

  function instantiate(
    module: WebAssembly.Module,
    operation: WasmOperation<'json'> & { readonly params: readonly [] },
    options: unknown,
    exports: WasmExports
  ): WasmSession {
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
