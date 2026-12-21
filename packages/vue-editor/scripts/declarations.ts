import { readFile, rename, writeFile } from 'node:fs/promises'

const directory = new URL('../dist/', import.meta.url)
const entry = new URL('index.d.ts', directory)
const source = await readFile(entry, 'utf8')
if (!source.includes('./MarkdownEditor.vue')) {
  throw new Error('Missing generated Vue component declaration')
}

await writeFile(
  entry,
  source
    .replace(/^import ['"]\.\/style\.css['"];?\r?\n/m, '')
    .replace(/(['"])\.\/MarkdownEditor\.vue\1/g, "'./MarkdownEditor.js'")
)

await rename(
  new URL('MarkdownEditor.vue.d.ts', directory),
  new URL('MarkdownEditor.d.ts', directory)
)
