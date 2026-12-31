export type Direction = 'request' | 'response'

export type ScalarShape =
  | { kind: 'boolean' }
  | { kind: 'string'; minLength?: number; maxLength?: number }
  | { kind: 'number'; min: number; max: number }
  | {
      kind: 'integer'
      format: 'uint8' | 'uint16' | 'uint32'
      min: number
      max: number
    }
  | { kind: 'literal'; value: string }
  | { kind: 'enum'; values: string[] }

export type ContractField = {
  name: string
  required: boolean
  shape: ContractShape
  description?: string | undefined
  default?: unknown
}

export type ContractShape =
  | ScalarShape
  | { kind: 'reference'; name: string }
  | { kind: 'nullable'; inner: ContractShape }
  | {
      kind: 'array'
      items: ContractShape
      minItems?: number
      maxItems?: number
    }
  | { kind: 'object'; fields: ContractField[] }
  | { kind: 'union'; variants: ContractShape[]; discriminator: string }

export type ContractDefinition = {
  name: string
  description?: string | undefined
  shape: ContractShape
}

export type ResolvedSchema = ContractDefinition & {
  definitions: ContractDefinition[]
}

export type OperationSchema = ResolvedSchema & {
  directions: Direction[]
}
