import type {
  Operation,
  OperationRole,
  ParserManifest
} from '../../model/manifest.ts'
import { block, quoted } from '../source.ts'
import { GoNames } from './names.ts'

const strings = (values: string[]) =>
  `[]string{${values.map(value => quoted(value)).join(',')}}`

export function goOperations(operations: Record<string, Operation>) {
  const names = new GoNames('Wasm operations')

  return Object.entries(operations).map(([name, op]) => {
    const variable = names.add(
      'operation' + name.charAt(0).toUpperCase() + name.slice(1)
    )

    return `var ${variable} = binding.Operation{Name:${quoted(name)}, Export:${quoted(op.export)}, Input:${quoted(op.input)}, Params:${strings(op.params)}, Result:${quoted(op.result)}, Configuration:${op.configuration}}`
  })
}

export function goOperationRoles(roles: Record<string, OperationRole>) {
  const names = new GoNames('Wasm projection roles')

  return Object.entries(roles).map(([name, role]) => {
    const fn = names.add(name + 'Role')

    return `func ${fn}(op Operation) operationRole {
      return operationRole{op: op, input: ${quoted(role.input)}, result: ${quoted(role.result)}, params: ${strings(role.params)}}
    }`
  })
}

export function goSignatureMap(exports: ParserManifest['abi']['exports']) {
  const signatures = Object.entries(exports).map(
    ([name, signature]) =>
      `${quoted(name)}: {Params:${strings(signature.params)}, Results:${strings(signature.results)}},`
  )

  return block('map[string]binding.Signature{', signatures)
}
