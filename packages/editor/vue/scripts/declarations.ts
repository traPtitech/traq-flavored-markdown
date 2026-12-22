import { readFile, readdir, rename, writeFile } from 'node:fs/promises'

const directory = new URL('../dist/', import.meta.url)

// Match the .js entry points emitted by Vite for NodeNext consumers.
for (const name of await readdir(directory)) {
  if (!name.endsWith('.vue.d.ts')) continue
  await rename(
    new URL(name, directory),
    new URL(name.replace('.vue.d.ts', '.d.ts'), directory)
  )
}

for (const name of await readdir(directory)) {
  if (!name.endsWith('.d.ts')) continue
  const file = new URL(name, directory)
  const source = await readFile(file, 'utf8')
  const normalized = source.replace(/(['"])(\.\/[^'"]+)\.vue\1/g, '$1$2.js$1')
  if (normalized !== source) await writeFile(file, normalized)
}
