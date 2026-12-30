import { defineConfig } from 'vitest/config'

import { editorTestConfig } from '../../../tools/workspace/testing/editor.js'

export default defineConfig({
  test: editorTestConfig()
})
