import type { Operation, ParserManifest } from '../model/manifest.ts'
import { GoNames } from './go-names.ts'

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

export function goSignatures(exports: ParserManifest['abi']['exports']) {
  return Object.entries(exports).map(
    ([name, signature]) =>
      `${JSON.stringify(name)}: {Params:${strings(signature.params)}, Results:${strings(signature.results)}},`
  )
}
