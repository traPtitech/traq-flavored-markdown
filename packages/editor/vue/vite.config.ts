import path from 'node:path'
import { fileURLToPath } from 'node:url'

import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'

const root = fileURLToPath(new URL('.', import.meta.url))

export default defineConfig({
  plugins: [vue()],
  build: {
    lib: {
      entry: {
        index: path.join(root, 'typescript/src/index.ts'),
        MarkdownEditor: path.join(root, 'typescript/src/MarkdownEditor.vue'),
        EditorContent: path.join(root, 'typescript/src/EditorContent.vue'),
        SuggestionMenu: path.join(root, 'typescript/src/SuggestionMenu.vue')
      },
      formats: ['es']
    },
    rolldownOptions: {
      external: id => !id.startsWith('.') && !path.isAbsolute(id)
    },
    // The workspace cleans dist before building styles and modules in parallel.
    emptyOutDir: false
  }
})
