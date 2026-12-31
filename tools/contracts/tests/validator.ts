import path from 'node:path'

import { pathToFileURL, write } from 'bun'
import ts from 'typescript'

import { withTempDirectory } from '../../workspace/infrastructure/temp-directory.ts'
import { packageRoot } from '../../workspace/paths.ts'
import { typescriptContracts } from '../emitters/typescript/declarations.ts'
import type { ResolvedSchema } from '../model/ir.ts'
import { contractModule } from '../model/module.ts'

const core = path.join(packageRoot('core'), 'typescript', 'src')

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

export function typeErrors(source: string) {
  return withTempDirectory('traq-declarations-', async directory => {
    const filename = path.join(directory, 'contracts.mts')
    await write(filename, source)

    const program = ts.createProgram([filename], {
      target: ts.ScriptTarget.ESNext,
      module: ts.ModuleKind.NodeNext,
      paths: {
        '@traq-flavored-markdown/core': [path.join(core, 'ast.ts')],
        '@traq-flavored-markdown/core/validation': [
          path.join(core, 'validation.ts')
        ]
      },
      types: [],
      noEmit: true,
      skipLibCheck: true,
      strict: true
    })

    return ts
      .getPreEmitDiagnostics(program)
      .map(diagnostic =>
        ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n')
      )
  })
}
