import path from 'node:path'

import { pathToFileURL, write } from 'bun'

import { withTempDirectory } from '../../workspace/infrastructure/temp-directory.ts'
import { packageRoot } from '../../workspace/paths.ts'
import { typescriptContracts } from '../emitters/typescript/declarations.ts'
import type { ResolvedSchema } from '../model/ir.ts'
import { contractModule } from '../model/module.ts'

export async function loadValidator(
  schema: ResolvedSchema
): Promise<(value: unknown) => boolean> {
  const generated = await loadGeneratedModule(
    typescriptContracts(contractModule([schema]))
  )

  return generated['is' + schema.name] as (value: unknown) => boolean
}

export async function loadGeneratedModule(
  source: string
): Promise<Record<string, unknown>> {
  const core = path.join(packageRoot('core'), 'typescript', 'src')
  const local = source.replace(
    /^(import .+ from )(['"])@traq-flavored-markdown\/core(\/validation)?\2/gm,
    (_, prefix, _quote, validation) =>
      prefix +
      JSON.stringify(
        pathToFileURL(path.join(core, validation ? 'validation.ts' : 'ast.ts'))
          .href
      )
  )

  return withTempDirectory('traq-contract-', async directory => {
    const filename = path.join(directory, 'generated.ts')
    await write(filename, local)

    return import(pathToFileURL(filename).href)
  })
}
