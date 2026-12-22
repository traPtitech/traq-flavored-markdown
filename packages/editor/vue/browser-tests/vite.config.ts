import { fileURLToPath } from 'node:url'

import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'

export default defineConfig({
  root: fileURLToPath(new URL('..', import.meta.url)),
  plugins: [vue()],
  server: {
    host: '127.0.0.1',
    port: 4181,
    strictPort: true,
    // Workspace rebuilds must not reload an input in the middle of an IME test.
    watch: null,
    hmr: false
  }
})
