import { type ContractDefinition, type ContractShape } from '../../model/ir.ts'
import { type ContractModule } from '../../model/module.ts'
import { block, lines, quoted, sections, sourceFile } from '../source.ts'
import { emitContractValidators } from './validators.ts'

function description(text?: string): string {
  if (!text) return ''

  return block(
    '/**',
    lines(
      text
        .replaceAll('*/', '* /')
        .split('\n')
        .map(line => ` * ${line}`)
    ),
    ' */'
  )
}

export function emitTypeScriptDeclarations(module: ContractModule) {
  const builtin = (name: string) =>
    module.definitions.has(name) ? 'globalThis.' + name : name

  function expression(contract: ContractShape): string {
    switch (contract.kind) {
      case 'reference':
        return contract.name

      case 'string':
      case 'boolean':
        return contract.kind

      case 'integer':
      case 'number':
        return 'number'

      case 'literal':
        return quoted(contract.value)

      case 'enum':
        return contract.values.map(value => quoted(value)).join(' | ')

      case 'union':
        return contract.variants.map(expression).join(' | ')

      case 'nullable':
        return `${expression(contract.inner)} | null`

      case 'array':
        return `${builtin('Array')}<${expression(contract.items)}>`

      case 'object':
        return contract.fields.length
          ? block(
              '{',
              lines(
                contract.fields.map(field =>
                  lines(
                    description(field.description),
                    `${quoted(field.name)}${field.required ? '' : '?'}: ${expression(field.shape)};`
                  )
                )
              )
            )
          : `${builtin('Record')}<string, never>`
    }
  }

  function emitTypeScriptDefinition(definition: ContractDefinition) {
    return lines(
      description(definition.description),
      `export type ${definition.name} = ${expression(definition.shape)};`
    )
  }

  return sections(
    [...module.definitions.values()].map(emitTypeScriptDefinition)
  )
}

export function typescriptContracts(
  module: ContractModule,
  header = '// Generated from Rust wire contracts. Do not edit.'
) {
  return sourceFile(
    lines(header, emitTypeScriptDeclarations(module)),
    emitContractValidators(module, '@traq-flavored-markdown/core/validation'),
    module.roots.map(
      ({ name }) =>
        `export const is${name} = (value: unknown): value is ${name} => validate${name}(value)`
    )
  )
}
