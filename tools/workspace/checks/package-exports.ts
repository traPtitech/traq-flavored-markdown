import { jsonObject } from '../../infrastructure/json.ts'
import type { NpmOwner } from '../descriptor.ts'

type PublicEntries = {
  modules: readonly string[]
  optional?: readonly string[]
  assets?: readonly string[]
}

const plugin = ['./syntax', './nodes', './renderer']
const editorStyles = ['./base.css', './theme.css', './style.css']

// Keep consumer expectations independent of the manifests being tested.
const entries: Record<NpmOwner, PublicEntries> = {
  core: { modules: ['.', './renderer', './html', './validation', './spi'] },
  'plugin-commonmark': { modules: plugin, optional: ['./highlight'] },
  'plugin-extensions': {
    modules: plugin,
    optional: ['./math'],
    assets: ['./index.css']
  },
  'plugin-traq': {
    modules: plugin,
    assets: ['./index.css', './styles/stamp.css', './styles/stamp-effect.css']
  },
  sdk: { modules: ['.', './spi'] },
  'profile-traq': {
    modules: [
      '.',
      './nodes',
      './spi',
      './renderer',
      './messages',
      './adapters'
    ],
    assets: ['./index.css']
  },
  'runtime-traq': {
    modules: [
      '.',
      './browser',
      './node',
      './spi',
      './renderer',
      './syntax',
      './nodes',
      './adapters'
    ],
    assets: ['./parser.wasm', './contract.json', './index.css']
  },
  'editor-core': { modules: ['.'] },
  'editor-engine': { modules: ['.'], assets: editorStyles },
  'editor-traq': { modules: ['.'] },
  'editor-vue': { modules: ['.'], assets: editorStyles }
}

export function isolatedImports(owner: NpmOwner, name: string) {
  return entries[owner].modules.map(entry => name + entry.slice(1))
}

export function validateArchive(
  owner: NpmOwner,
  exports: unknown,
  files: ReadonlySet<string>
) {
  const published = jsonObject(exports, owner + '.exports')
  const { modules, optional = [], assets = [] } = entries[owner]
  const expected = new Set([...modules, ...optional, ...assets])

  for (const key of Object.keys(published)) {
    if (!expected.has(key)) {
      throw new Error(owner + ': unexpected export ' + key)
    }
  }

  function requireFile(file: string) {
    if (!files.has(file)) throw new Error(owner + ': missing ' + file)
  }

  function requireTarget(key: string, target: unknown, suffix: string) {
    if (
      typeof target !== 'string' ||
      !target.startsWith('./dist/') ||
      !target.endsWith(suffix)
    ) {
      throw new Error(owner + ': invalid export target for ' + key)
    }

    requireFile(target.slice(2))
  }

  for (const key of expected) {
    if (!Object.hasOwn(published, key)) {
      throw new Error(owner + ': missing export ' + key)
    }
  }

  for (const key of [...modules, ...optional]) {
    const conditions = jsonObject(published[key], owner + ' export ' + key)
    const runtime = owner === 'runtime-traq' && key === '.'
    const keys = runtime ? ['types', 'node', 'default'] : ['types', 'import']

    const actual = Object.keys(conditions)
    if (
      actual.length !== keys.length ||
      keys.some((key, index) => actual[index] !== key)
    ) {
      throw new Error(
        owner + ': expected ' + keys.join(', ') + ' conditions for ' + key
      )
    }

    for (const condition of keys) {
      requireTarget(
        key + ' ' + condition,
        conditions[condition],
        condition === 'types' ? '.d.ts' : '.js'
      )
    }
  }

  for (const key of assets) {
    requireTarget(key, published[key], key.slice(key.lastIndexOf('.')))
  }

  const metadata = new Set(['package.json', 'LICENSE'])
  if (owner === 'runtime-traq') metadata.add('THIRD_PARTY_NOTICES.md')

  for (const file of metadata) requireFile(file)

  if (owner === 'sdk') {
    requireFile('dist/runtime/index.js')
    requireFile('dist/runtime/index.d.ts')
  }

  for (const file of files) {
    if (owner !== 'runtime-traq' && file.endsWith('.wasm')) {
      throw new Error(owner + ': unexpected Wasm file ' + file)
    }

    if (
      !file.startsWith('dist/') &&
      file !== 'README.md' &&
      !metadata.has(file)
    ) {
      throw new Error(owner + ': unexpected archive file ' + file)
    }

    if (
      (owner === 'profile-traq' || owner === 'runtime-traq') &&
      /^dist\/editor[./]/.test(file)
    ) {
      throw new Error(owner + ': shipped editor code ' + file)
    }
  }
}
