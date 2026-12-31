import { emitGoDeclarations } from '../../../../tools/contracts/emitters/go/declarations.ts'
import { goFile } from '../../../../tools/contracts/emitters/go/types.ts'
import {
  lines,
  sections,
  sourceFile
} from '../../../../tools/contracts/emitters/source.ts'
import { emitTypeScriptDeclarations } from '../../../../tools/contracts/emitters/typescript/declarations.ts'
import { emitContractValidators } from '../../../../tools/contracts/emitters/typescript/validators.ts'
import { type ResolvedSchema } from '../../../../tools/contracts/model/ir.ts'
import { contractModule } from '../../../../tools/contracts/model/module.ts'

export function processingFiles(
  schemas: Record<string, ResolvedSchema>,
  {
    catalogSchema,
    goNames,
    goPackage = 'markdown',
    goRoots = Object.keys(schemas),
    name = 'processing'
  }: {
    catalogSchema?: ResolvedSchema | undefined
    goNames?: Record<string, string>
    goPackage?: string
    goRoots?: readonly string[]
    name?: string
  } = {}
) {
  const catalog = catalogSchema ? [catalogSchema] : []
  const contracts = contractModule([...catalog, ...Object.values(schemas)])

  const goContracts = contractModule([
    ...catalog,
    ...goRoots.map(name => {
      if (!Object.hasOwn(schemas, name)) {
        throw new Error('Missing Go contract: ' + name)
      }

      return schemas[name]!
    })
  ])

  return new Map([
    [
      `typescript/src/generated/${name}.ts`,
      sourceFile(
        lines(
          '// Generated from Rust wire contracts. Do not edit.',
          sections([...emitTypeScriptDeclarations(contracts).values()])
        ),
        emitContractValidators(
          contracts,
          '@traq-flavored-markdown/core/validation'
        ),
        contracts.roots.map(
          ({ name }) =>
            `export const is${name} = (value: unknown): value is ${name} => validate${name}(value)`
        )
      )
    ],
    [
      `go/generated_${name}.go`,
      goFile(
        goPackage,
        emitGoDeclarations(goContracts, [], {
          names: goNames,
          externalNames: new Set(['ParsePhase'])
        })
      )
    ]
  ])
}
