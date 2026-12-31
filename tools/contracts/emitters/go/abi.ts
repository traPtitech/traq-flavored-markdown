import type {
  Operation,
  OperationRole,
  ParserManifest
} from '../../model/manifest.ts'
import { GoNames } from './names.ts'

const strings = (values: string[]) =>
  `[]string{${values.map(value => JSON.stringify(value)).join(',')}}`

export function goOperations(operations: Record<string, Operation>) {
  const names = new GoNames('Wasm operations')

  return Object.entries(operations).map(([name, op]) => {
    const variable = names.add(
      'operation' + name.charAt(0).toUpperCase() + name.slice(1)
    )

    return `var ${variable} = binding.Operation{Name:${JSON.stringify(name)}, Export:${JSON.stringify(op.export)}, Input:${JSON.stringify(op.input)}, Params:${strings(op.params)}, Result:${JSON.stringify(op.result)}, Configuration:${op.configuration}}`
  })
}

export function goOperationRoles(roles: Record<string, OperationRole>) {
  const names = new GoNames('Wasm projection roles')

  return Object.entries(roles).map(([name, role]) => {
    const fn = names.add(name + 'Role')

    return `func ${fn}(op Operation) operationRole {
      return operationRole{op: op, input: ${JSON.stringify(role.input)}, result: ${JSON.stringify(role.result)}, params: ${strings(role.params)}}
    }`
  })
}

export function goSignatures(exports: ParserManifest['abi']['exports']) {
  return Object.entries(exports).map(
    ([name, signature]) =>
      `${JSON.stringify(name)}: {Params:${strings(signature.params)}, Results:${strings(signature.results)}},`
  )
}
