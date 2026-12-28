import {
  type NodeVariant,
  schema
} from '@traq-flavored-markdown/profile-traq/nodes'
import {
  type Runtime,
  compileRuntime,
  createRuntime
} from '@traq-flavored-markdown/sdk/spi'

import { wasmContractId } from './generated/abi.js'
import { processingExtension } from './processing.js'

export type BundledRuntime = Pick<
  Runtime<NodeVariant>,
  'capabilities' | 'compile' | 'prepare' | 'dispose' | typeof Symbol.dispose
>

export async function createBundledRuntime(
  wasm: Uint8Array | WebAssembly.Module
): Promise<BundledRuntime> {
  const runtime = await createRuntime(wasm, schema, {
    expectedContractId: wasmContractId,
    extensions: [processingExtension]
  })

  return Object.freeze({
    compile: runtime.compile,
    prepare: runtime.prepare,
    get capabilities() {
      return runtime.capabilities
    },
    dispose: runtime.dispose,
    [Symbol.dispose]: runtime.dispose
  })
}

export function runtimeFactory(load: () => Promise<Uint8Array>) {
  let compiled: Promise<WebAssembly.Module> | undefined
  return async function createRuntime() {
    compiled ??= load().then(compileRuntime)
    const pending = compiled

    try {
      return await createBundledRuntime(await pending)
    } catch (error) {
      // Another caller may already have started a retry.
      if (compiled === pending) compiled = undefined
      throw error
    }
  }
}
