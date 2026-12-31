import type { ContractModule } from '../../model/module.ts'
import { lines, sections, sourceFile } from '../source.ts'
import { type TypeScriptPlan, planTypeScript } from './plan.ts'
import { emitContractValidators } from './validators.ts'

export function emitTypeScriptDeclarations(plan: TypeScriptPlan) {
  return sections(
    plan.declarations.map(({ doc, name, type }) =>
      lines(doc, `export type ${name} = ${type};`)
    )
  )
}

export function typescriptContracts(
  module: ContractModule,
  header = '// Generated from Rust wire contracts. Do not edit.'
) {
  const plan = planTypeScript(module)
  return sourceFile(
    lines(header, emitTypeScriptDeclarations(plan)),
    emitContractValidators(plan),
    module.roots.map(
      ({ name }) =>
        `export const is${name} = (value: unknown): value is ${name} => validate${name}(value)`
    )
  )
}
