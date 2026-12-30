import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vitest/config'

import { editorTestConfig } from '../../../tools/workspace/testing/editor.js'

export default defineConfig({
  plugins: [vue()],
  test: editorTestConfig()
})
