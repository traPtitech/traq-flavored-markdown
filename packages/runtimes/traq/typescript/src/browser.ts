import { runtimeFactory } from './bundled.js'

export * from './public.js'

export const createRuntime = runtimeFactory(async () => {
  const response = await fetch(new URL('./parser.wasm', import.meta.url))
  if (!response.ok) throw new Error('HTTP ' + response.status)
  return new Uint8Array(await response.arrayBuffer())
})
