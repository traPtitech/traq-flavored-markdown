export const editorTestPattern = 'typescript/tests/**/*.test.ts'

export function editorTestConfig() {
  return {
    environment: 'jsdom',
    // Keep file URLs and a single copy of the runtime AST types across both projects.
    server: { deps: { external: [/[/\\]packages[/\\].*[/\\]dist[/\\]/] } },
    include: [editorTestPattern],
    setupFiles: ['../engine/typescript/tests/setup.ts'],
    maxWorkers: 2
  }
}
