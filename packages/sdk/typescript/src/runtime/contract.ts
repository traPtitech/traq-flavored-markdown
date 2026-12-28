import { abiExports } from '../generated/abi.js'
import { MarkdownError } from './errors.js'
import type {
  RuntimeOptions,
  WasmExports,
  WasmExtension,
  WasmOperation
} from './types.js'
import { WasmInstance } from './wasm-instance.js'

export function inspectRuntime(
  compiled: WebAssembly.Module,
  options: RuntimeOptions
) {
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

  const sessionExports: WasmExports = Object.fromEntries([
    ...Object.entries(abiExports),
    ...[...extensions.values()].flatMap(({ exports }) =>
      Object.entries(exports)
    )
  ])

  return {
    metadata,
    sessionExports,
    extensionNames: [...extensions.keys()],
    supportsExtension: (extension: Pick<WasmExtension, 'name' | 'id'>) =>
      findExtensionExports(extension) !== undefined,
    requireExtensionExport
  }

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
}
