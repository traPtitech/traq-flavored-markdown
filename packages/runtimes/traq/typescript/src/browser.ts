import { MarkdownError } from '@traq-flavored-markdown/sdk'

import { runtimeFactory } from './bundled.js'

export * from './public.js'

export const createRuntime = runtimeFactory(async () => {
  try {
    const response = await fetch(new URL('./parser.wasm', import.meta.url))
    if (!response.ok) throw new Error('HTTP ' + response.status)
    return new Uint8Array(await response.arrayBuffer())
  } catch (cause) {
    throw new MarkdownError(
      { code: 'transport_error', message: 'Unable to load Wasm' },
      'load',
      cause
    )
  }
})
