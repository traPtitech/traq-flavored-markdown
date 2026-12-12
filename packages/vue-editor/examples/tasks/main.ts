import {
  analyzeForEditing,
  describeSource
} from '@traq-flavored-markdown/profile-traq/editor'
import '@traq-flavored-markdown/profile-traq/index.css'
import wasmUrl from '@traq-flavored-markdown/runtime-traq/parser.wasm?url'
import type { MarkdownServices } from '@traq-flavored-markdown/vue-editor'
import '@traq-flavored-markdown/vue-editor/index.css'
import { createApp } from 'vue'

import {
  createHtmlRenderer,
  createRuntime,
  presets
} from '../../../../tests/support/traq-markdown.ts'
import App from './App.vue'

// The host owns initialization and disposal. The component never fetches Wasm.
async function main() {
  const response = await fetch(wasmUrl)
  if (!response.ok) throw new Error(`Unable to load parser: ${response.status}`)

  const runtime = await createRuntime(
    new Uint8Array(await response.arrayBuffer())
  )

  const parser = runtime.createParser(presets.traq.v1)
  const renderer = createHtmlRenderer()

  const markdown: MarkdownServices = {
    analyze: (source: string) =>
      describeSource(analyzeForEditing(parser.parseWithSyntax(source))),

    render: (document, node) =>
      renderer.createSession(document).render({ roots: [node] })
  }

  const app = createApp(App, { markdown })
  app.mount('#app')

  window.addEventListener(
    'pagehide',
    () => {
      app.unmount()
      runtime.dispose()
    },
    { once: true }
  )
}

main().catch(error => {
  const root = document.querySelector('#app')
  if (root) root.textContent = String(error)
})
