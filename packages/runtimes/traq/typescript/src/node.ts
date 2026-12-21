import { readFile } from 'node:fs/promises'

import { runtimeFactory } from './bundled.js'

export * from './public.js'

export const createRuntime = runtimeFactory(() =>
  readFile(new URL('./parser.wasm', import.meta.url))
)
