import { enumName } from '../../../../tools/contracts/emitters/go-names.ts'
import {
  emitGoDeclarations,
  goFile,
  goFragment,
  mergeGo
} from '../../../../tools/contracts/emitters/go.ts'
import {
  block,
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
  directions: Readonly<Record<string, Direction>> = {}
) {
  const contracts = normalizeContracts(Object.values(schemas), directions)

  const goRoots = [
    'Extraction',
    'ExtractorOptions',
    'PlainTextOptions',
    'ProcessorOptions',
    'ProcessorConfiguration'
  ]
  const goContracts = normalizeContracts(
    goRoots.flatMap(name => (schemas[name] ? [schemas[name]] : [])),
    directions
  )
  const referenceKind = goContracts.definitions.get('ReferenceKind')?.shape
  const referenceAliases =
    referenceKind?.kind === 'enum'
      ? goFragment(
          sections(
            lines(
              '// ReferenceKind classifies a traQ reference.',
              'type ReferenceKind = traq.ReferenceKind'
            ),
            block(
              'const (',
              referenceKind.values.map(
                value =>
                  `ReferenceKind${enumName(value)} = traq.ReferenceKind${enumName(value)}`
              ),
              ')'
            )
          ),
          ['traq']
        )
      : goFragment('')
  return new Map([
    [
      'typescript/src/generated/processing.ts',
      sourceFile(
        lines(
          '// Generated from Rust processing contracts. Do not edit.',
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
      'go/generated_processing.go',
      goFile(
        'markdown',
        mergeGo(
          referenceAliases,
          emitGoDeclarations(goContracts, [], {
            privateNames: new Set(['ProcessorConfiguration']),
            externalNames: new Set(
              referenceKind?.kind === 'enum' ? ['ReferenceKind'] : []
            )
          })
        )
      )
    ]
  ])
}
