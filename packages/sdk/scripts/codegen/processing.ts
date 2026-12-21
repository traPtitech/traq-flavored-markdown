import {
  emitGoDeclarations,
  goFile
} from '../../../../tools/contracts/emitters/go.ts'
import {
  lines,
  sections,
  sourceFile
} from '../../../../tools/contracts/emitters/source.ts'
import { emitContractValidators } from '../../../../tools/contracts/emitters/typescript-validators.ts'
import { emitTypeScriptDeclarations } from '../../../../tools/contracts/emitters/typescript.ts'
import {
  type Direction,
  normalizeContracts
} from '../../../../tools/contracts/model/ir.ts'
import type { RawSchema } from '../../../../tools/contracts/model/schema.ts'

export function processingFiles(
  schemas: Record<string, RawSchema>,
  directions: Readonly<Record<string, Direction>> = {},
  {
    catalogSchema,
    goNames,
    goPackage = 'markdown',
    goRoots = Object.keys(schemas),
    name = 'processing'
  }: {
    catalogSchema?: RawSchema | undefined
    goNames?: Record<string, string>
    goPackage?: string
    goRoots?: readonly string[]
    name?: string
  } = {}
) {
  const catalog = catalogSchema ? [catalogSchema] : []
  const contracts = normalizeContracts(
    [...catalog, ...Object.values(schemas)],
    directions
  )

  const goContracts = normalizeContracts(
    [
      ...catalog,
      ...goRoots.flatMap(name => (schemas[name] ? [schemas[name]] : []))
    ],
    directions
  )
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
          name =>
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
