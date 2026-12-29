import path from 'node:path'

import { pathToFileURL, write } from 'bun'
import ts from 'typescript'

import { withTempDirectory } from '../../workspace/infrastructure/temp-directory.ts'
import { packageRoot } from '../../workspace/paths.ts'
import { emitTypeScriptValidators } from '../emitters/typescript-validators.ts'
import type { ResolvedSchema } from '../model/ir.ts'

export async function loadValidator(
  schema: ResolvedSchema
): Promise<(value: unknown) => boolean> {
  const core = path.join(packageRoot('core'), 'typescript', 'src')
  const source = emitTypeScriptValidators(
    [[`example::${schema.name}`, schema]],
    pathToFileURL(path.join(core, 'validation.ts')).href,
    pathToFileURL(path.join(core, 'ast.ts')).href
  )

  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext
    }
  }).outputText

  return withTempDirectory('traq-validator-', async directory => {
    const filename = path.join(directory, 'validator.mjs')
    await write(filename, compiled)
    const { definitions } = await import(pathToFileURL(filename).href)
    return definitions[schema.name].validateData
  })
}
