import { type Runtime, createRuntime, v1 } from '@traq-flavored-markdown/traq'
import { createMarkdownServices } from '@traq-flavored-markdown/traq/editor'
import '@traq-flavored-markdown/traq/index.css'
import { createHtmlRenderer } from '@traq-flavored-markdown/traq/renderer'
import '@traq-flavored-markdown/vue-editor/index.css'
import { type Component, createApp } from 'vue'

export async function mount(root: Component) {
  const container = document.querySelector('#app')
  if (!container) throw new Error('Missing application container')

  let runtime: Runtime | undefined
  try {
    runtime = await createRuntime()
    const markdown = createMarkdownServices({
      parser: runtime.createParser(v1),
      renderer: createHtmlRenderer()
    })

    const app = createApp(root, { markdown })
    app.mount(container)

    window.addEventListener('pagehide', event => {
      if (event.persisted) return

      app.unmount()
      runtime?.dispose()
    })
  } catch (error) {
    runtime?.dispose()
    container.textContent = String(error)
  }
}
