import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [vue()],
  test: {
    environment: 'jsdom',
    // Preserve file URLs for the Node runtime and a single copy of its AST types.
    server: { deps: { external: [/[/\\]packages[/\\].*[/\\]dist[/\\]/] } },
    include: ['typescript/tests/**/*.test.ts'],
    setupFiles: ['../engine/typescript/tests/setup.ts'],
    maxWorkers: 2
  }
})
