import { isNpmOwner } from './descriptor.ts'
import { createBindingGeneration } from './generation/bindings.ts'
import { bindingOwners } from './generation/registry.ts'

export async function generate(args: readonly string[]) {
  const [mode, owner, input, ...rest] = args
  const generation = createBindingGeneration()

  if (mode === undefined) return generation.generateWorkspace()

  if (
    mode !== '--bindings' ||
    rest.length ||
    (owner !== undefined &&
      (!isNpmOwner(owner) || !bindingOwners.includes(owner)))
  ) {
    throw new Error(
      `usage: bun run generate:bindings [${bindingOwners.join('|')}] [contracts-dir]`
    )
  }

  await generation.generateBindings({ owner, input })
}

if (import.meta.main) await generate(Bun.argv.slice(2))
