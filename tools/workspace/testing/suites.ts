import {
  browserTestPatterns,
  vueBrowserPattern
} from '../../../tests/support/browser-patterns.ts'
import { editorTestPattern } from './editor.ts'

function editorSuite(project: 'engine' | 'vue') {
  return {
    project: `editor-${project}` as const,
    resources: 'Built editor packages, runtime Wasm and jsdom',
    include: [`packages/editor/${project}/${editorTestPattern}`]
  }
}

export const suites = {
  unit: {
    timeout: 5000,
    resources:
      'JavaScript and local test fixtures; no parser Wasm or Go process',
    include: [
      'packages/core/typescript/tests/**/*.spec.ts',
      'packages/editor/{core,traq}/typescript/tests/unit/**/*.spec.ts',
      'packages/plugins/*/typescript/tests/**/*.spec.ts',
      'packages/sdk/typescript/tests/**/*.spec.ts',
      'packages/profiles/traq/typescript/tests/**/*.spec.ts',
      'packages/runtimes/traq/typescript/tests/**/*.spec.ts',
      'tests/integration/typescript/unit/**/*.spec.ts',
      'packages/sdk/scripts/contract-identity.spec.ts',
      'packages/runtimes/traq/scripts/wasm/compile.spec.ts',
      'packages/profiles/traq/scripts/recipes.spec.ts',
      'tools/workspace/{build,checks,generation,infrastructure,testing,release}/**/*.spec.ts',
      'tools/workspace/{package-graph,release,toolchains}.spec.ts',
      'tools/contracts/tests/{contract-fields,generation,groups,ir,manifest,output-manifest,source,wire}.spec.ts'
    ],
    exclude: ['tools/workspace/testing/bindings.spec.ts']
  },
  assembly: {
    timeout: 30000,
    resources: 'Built TypeScript packages, exported contracts, CSS',
    include: [
      'packages/plugins/traq/scripts/styles.spec.ts',
      'packages/profiles/traq/scripts/styles.spec.ts',
      'tools/workspace/testing/bindings.spec.ts'
    ]
  },
  codegen: {
    timeout: 60000,
    resources: 'Go compiler and generated temporary modules; run serially',
    include: [
      'tools/contracts/tests/{go-contract,conformance,contract-integers,contract-strings,contract-unions}.spec.ts'
    ]
  },
  workspace: {
    timeout: 60000,
    resources: 'Go module commands and temporary workspaces; run serially',
    include: ['tools/workspace/{go-mod-tidy,go-workspace,release-go}.spec.ts']
  },
  wasm: {
    timeout: 30000,
    resources: 'Fresh bundled/parser Wasm and built SDK; run serially',
    include: [
      'packages/runtimes/traq/scripts/wasm/artifacts.spec.ts',
      'tests/integration/typescript/wasm/**/*.spec.ts'
    ]
  },
  editor: editorSuite('engine'),
  vue: editorSuite('vue')
} as const

export type SuiteName = keyof typeof suites

export const testGroups = {
  ...suites,
  corpus: {
    include: ['tools/corpus/**/*.spec.{ts,tsx}'],
    exclude: ['tools/corpus/**/*.browser.spec.{ts,tsx}']
  },
  browser: { include: browserTestPatterns },
  'vue-browser': {
    include: ['packages/editor/vue/browser-tests/' + vueBrowserPattern]
  }
} as const

export type TestGroup = keyof typeof testGroups
