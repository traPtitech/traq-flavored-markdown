import {
  type NodeVariant,
  schema
} from '@traq-flavored-markdown/profile-traq/nodes'
import { compileRuntime, createRuntime } from '@traq-flavored-markdown/sdk/spi'

import {
  type TraqRuntime,
  attachProcessing,
  processingExtension
} from './processing.js'

export type BundledRuntime = TraqRuntime<NodeVariant>

export async function createBundledRuntime(
  wasm: Uint8Array | WebAssembly.Module
): Promise<BundledRuntime> {
  const runtime = await createRuntime(wasm, schema, {
    sourceText: { kind: 'commonmark.text', field: 'value' },
    extensions: [processingExtension]
  })

  return Object.freeze({
    createParser: runtime.createParser,
    get capabilities() {
      return runtime.capabilities
    },
    dispose: runtime.dispose,
    [Symbol.dispose]: runtime.dispose,
    ...attachProcessing(runtime)
  })
}

export function runtimeFactory(load: () => Promise<Uint8Array>) {
  let compiled: Promise<WebAssembly.Module> | undefined
  return async function createRuntime() {
    compiled ??= load()
      .then(compileRuntime)
      .catch((error: unknown) => {
        compiled = undefined
        throw error
      })
    return createBundledRuntime(await compiled)
  }
}
