// Generated from Rust node payload types. Do not edit.
import {
  type DeepReadonly,
  createDocumentSchema,
  defineNode
} from '@traq-flavored-markdown/core'
import {
  arrayOf,
  boolean,
  nullable,
  oneOf,
  recordOf,
  string,
  taggedUnion
} from '@traq-flavored-markdown/core/validation'

// Generated from Rust contracts. Do not edit.
export type BlockMath = {
  tex: string
}

export type Cell = Record<string, never>

export type HeaderRow = Record<string, never>

export type InlineMath = {
  tex: string
}

export type Mark = Record<string, never>

export type Row = Record<string, never>

export type Strikethrough = Record<string, never>

export type Table = {
  alignments: Array<Alignment | null>
}

export type Alignment = 'left' | 'center' | 'right'

export const contractValues = Object.freeze({
  Alignment: Object.freeze(['left', 'center', 'right'] as const)
})

export const arrayLimits = Object.freeze({
  Table: Object.freeze({ alignments: Object.freeze({ minItems: 1 }) })
})

export type NodeVariant =
  | { kind: 'extensions.block_math'; data: BlockMath }
  | { kind: 'extensions.cell'; data: Cell }
  | { kind: 'extensions.header_row'; data: HeaderRow }
  | { kind: 'extensions.inline_math'; data: InlineMath }
  | { kind: 'extensions.mark'; data: Mark }
  | { kind: 'extensions.row'; data: Row }
  | { kind: 'extensions.strikethrough'; data: Strikethrough }
  | { kind: 'extensions.table'; data: Table }

const validateBlockMath = recordOf({ tex: string }) as (
  value: unknown
) => value is BlockMath

const validateCell = recordOf({}) as (value: unknown) => value is Cell

const validateHeaderRow = recordOf({}) as (value: unknown) => value is HeaderRow

const validateInlineMath = recordOf({ tex: string }) as (
  value: unknown
) => value is InlineMath

const validateMark = recordOf({}) as (value: unknown) => value is Mark

const validateRow = recordOf({}) as (value: unknown) => value is Row

const validateStrikethrough = recordOf({}) as (
  value: unknown
) => value is Strikethrough

const validateAlignment = oneOf('left', 'center', 'right')

const validateTable = recordOf({
  alignments: arrayOf(nullable(validateAlignment), 1)
}) as (value: unknown) => value is Table

export const names = Object.freeze({
  BlockMath: 'extensions.block_math',
  Cell: 'extensions.cell',
  HeaderRow: 'extensions.header_row',
  InlineMath: 'extensions.inline_math',
  Mark: 'extensions.mark',
  Row: 'extensions.row',
  Strikethrough: 'extensions.strikethrough',
  Table: 'extensions.table'
} as const)

export const definitions = Object.freeze({
  BlockMath: defineNode({
    kind: names.BlockMath,
    data: validateBlockMath,
    structure: { role: 'block', children: { kind: 'leaf' } }
  }),
  Cell: defineNode({
    kind: names.Cell,
    data: validateCell,
    structure: {
      role: 'structural',
      children: { kind: 'roles', roles: ['inline'], nonempty: false },
      parents: ['extensions.header_row', 'extensions.row']
    }
  }),
  HeaderRow: defineNode({
    kind: names.HeaderRow,
    data: validateHeaderRow,
    structure: {
      role: 'structural',
      children: { kind: 'types', types: ['extensions.cell'], nonempty: true },
      parents: ['extensions.table']
    }
  }),
  InlineMath: defineNode({
    kind: names.InlineMath,
    data: validateInlineMath,
    structure: { role: 'inline', children: { kind: 'leaf' } }
  }),
  Mark: defineNode({
    kind: names.Mark,
    data: validateMark,
    structure: {
      role: 'inline',
      children: { kind: 'roles', roles: ['inline'], nonempty: false }
    }
  }),
  Row: defineNode({
    kind: names.Row,
    data: validateRow,
    structure: {
      role: 'structural',
      children: { kind: 'types', types: ['extensions.cell'], nonempty: true },
      parents: ['extensions.table']
    }
  }),
  Strikethrough: defineNode({
    kind: names.Strikethrough,
    data: validateStrikethrough,
    structure: {
      role: 'inline',
      children: { kind: 'roles', roles: ['inline'], nonempty: false }
    }
  }),
  Table: defineNode({
    kind: names.Table,
    data: validateTable,
    structure: {
      role: 'block',
      children: {
        kind: 'sequence',
        prefix: ['extensions.header_row'],
        rest: 'extensions.row',
        arityField: 'alignments'
      }
    }
  })
})

export const schema = createDocumentSchema<NodeVariant>({
  definitions: Object.values(definitions)
})

// Check this payload only; children can still contain unknown nodes.
export function isKnownNode<T extends { kind: string; data: unknown }>(
  node: T
): node is T & DeepReadonly<NodeVariant> {
  return schema.isKnownNode(node)
}
