import type { Operation } from '../../model/manifest.ts'
import { quoted } from '../source.ts'

export function frozenConstant(name: string, value: object) {
  return `export const ${name} = Object.freeze(${quoted(value)} as const)`
}

export function typescriptOperations(operations: Record<string, Operation>) {
  const descriptors = Object.entries(operations).map(([name, operation]) => [
    name,
    { name, ...operation }
  ])

  return frozenConstant('operations', Object.fromEntries(descriptors))
}
