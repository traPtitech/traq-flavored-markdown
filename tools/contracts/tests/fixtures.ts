import type {
  ContractDefinition,
  ContractShape,
  Direction,
  OperationSchema,
  ResolvedSchema
} from '../model/ir.ts'

export function schema(
  name: string,
  shape: ContractShape,
  definitions: ContractDefinition[] = []
): ResolvedSchema {
  return { name, shape, definitions }
}

export function operationSchema(
  name: string,
  shape: ContractShape,
  direction: Direction | Direction[],
  definitions: ContractDefinition[] = []
): OperationSchema {
  return {
    ...schema(name, shape, definitions),
    directions: Array.isArray(direction) ? direction : [direction]
  }
}

export function object(
  fields: Record<string, ContractShape>,
  optional: string[] = []
): Extract<ContractShape, { kind: 'object' }> {
  return {
    kind: 'object',
    fields: Object.entries(fields).map(([name, shape]) => ({
      name,
      required: !optional.includes(name),
      shape
    }))
  }
}

export const ref = (name: string): ContractShape => ({
  kind: 'reference',
  name
})

export function uint(
  format: 'uint8' | 'uint16' | 'uint32' = 'uint32',
  min = 0,
  max = { uint8: 255, uint16: 65535, uint32: 0xffffffff }[format]
): Extract<ContractShape, { kind: 'integer' }> {
  return { kind: 'integer', format, min, max }
}
