import { schema } from '@traq-flavored-markdown/profile-traq/nodes'
import { MarkdownError, type Runtime } from '@traq-flavored-markdown/sdk'
import { compileRuntime, createRuntime } from '@traq-flavored-markdown/sdk/spi'

import { processingExtension, wasmContractId } from './generated/abi.js'

export async function createBundledRuntime(
  wasm: Uint8Array | WebAssembly.Module
): Promise<Runtime> {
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
  async function loadModule() {
    let bytes: Uint8Array

    try {
      bytes = await load()
    } catch (cause) {
      throw new MarkdownError(
        { code: 'transport_error', message: 'Unable to load Wasm' },
        'load',
        cause
      )
    }

    return compileRuntime(bytes)
  }

  let compiled: Promise<WebAssembly.Module> | undefined

  return async function createRuntime() {
    compiled ??= loadModule()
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
