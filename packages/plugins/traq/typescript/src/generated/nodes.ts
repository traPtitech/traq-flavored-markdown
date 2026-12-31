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
/**
 * A source blank line preserved for document layout.
 */
export type BlankLine = Record<string, never>

export type Embedding = {
  id: ReferenceIdentity
  label: string
  /**
   * Original JSON notation, available to renderers that display it as text.
   */
  literal: string
  type: EmbeddingKind
}

export type EmbeddingKind = 'file' | 'message'

/**
 * Lossless authored ID with its semantic identity parsed once on construction.
 * Invalid UUIDs remain accepted syntax and serialize exactly as authored.
 */
export type ReferenceIdentity = string

export type Reference = {
  id: ReferenceIdentity
  label: string
  type: ReferenceKind
}

export type ReferenceKind = 'user' | 'group' | 'channel'

export type Spoiler = Record<string, never>

export type Stamp = {
  effects: StampEffects
  kind: StampKind
  literal: string
}

export type StampAnimation =
  | 'rotate'
  | 'rotate-inv'
  | 'wiggle'
  | 'parrot'
  | 'zoom'
  | 'inversion'
  | 'turn'
  | 'turn-v'
  | 'happa'
  | 'pyon'
  | 'flashy'
  | 'pull'
  | 'atsumori'
  | 'stretch'
  | 'stretch-v'
  | 'conga'
  | 'conga-inv'
  | 'rainbow'
  | 'ascension'
  | 'shake'
  | 'party'
  | 'attract'

export type StampEffects = {
  animations: Array<StampAnimation>
  size: StampSize
}

/**
 * Syntax and display data are parsed once, before any host renders the stamp.
 */
export type StampKind =
  | {
      name: string
      type: 'normal'
    }
  | {
      name: string
      type: 'user'
    }
  | {
      rgb: number
      type: 'hex_color'
    }
  | {
      rgba: number
      type: 'hex_rgba_color'
    }
  | {
      hue: number
      lightness: number
      saturation: number
      type: 'hsl_color'
    }

export type StampSize = 'none' | 'ex-large' | 'large' | 'small'

export const contractValues = Object.freeze({
  EmbeddingKind: Object.freeze(['file', 'message'] as const),
  ReferenceKind: Object.freeze(['user', 'group', 'channel'] as const),
  StampAnimation: Object.freeze([
    'rotate',
    'rotate-inv',
    'wiggle',
    'parrot',
    'zoom',
    'inversion',
    'turn',
    'turn-v',
    'happa',
    'pyon',
    'flashy',
    'pull',
    'atsumori',
    'stretch',
    'stretch-v',
    'conga',
    'conga-inv',
    'rainbow',
    'ascension',
    'shake',
    'party',
    'attract'
  ] as const),
  StampSize: Object.freeze(['none', 'ex-large', 'large', 'small'] as const)
})

export const arrayLimits = Object.freeze({
  StampEffects: Object.freeze({ animations: Object.freeze({ maxItems: 5 }) })
})

export type NodeVariant =
  | { kind: 'traq.blank_line'; data: BlankLine }
  | { kind: 'traq.embedding'; data: Embedding }
  | { kind: 'traq.reference'; data: Reference }
  | { kind: 'traq.spoiler'; data: Spoiler }
  | { kind: 'traq.stamp'; data: Stamp }

const validateBlankLine = recordOf({}) as (value: unknown) => value is BlankLine

const validateReferenceIdentity = string

const validateEmbeddingKind = oneOf('file', 'message')

const validateEmbedding = recordOf({
  id: validateReferenceIdentity,
  label: string,
  literal: string,
  type: validateEmbeddingKind
}) as (value: unknown) => value is Embedding

const validateReferenceKind = oneOf('user', 'group', 'channel')

const validateReference = recordOf({
  id: validateReferenceIdentity,
  label: string,
  type: validateReferenceKind
}) as (value: unknown) => value is Reference

const validateSpoiler = recordOf({}) as (value: unknown) => value is Spoiler

const validateStampAnimation = oneOf(
  'rotate',
  'rotate-inv',
  'wiggle',
  'parrot',
  'zoom',
  'inversion',
  'turn',
  'turn-v',
  'happa',
  'pyon',
  'flashy',
  'pull',
  'atsumori',
  'stretch',
  'stretch-v',
  'conga',
  'conga-inv',
  'rainbow',
  'ascension',
  'shake',
  'party',
  'attract'
)

const validateStampSize = oneOf('none', 'ex-large', 'large', 'small')

const validateStampEffects = recordOf({
  animations: arrayOf(validateStampAnimation, 0, 5),
  size: validateStampSize
})

const validateStampKind = taggedUnion('type', [
  ['normal', recordOf({ name: string, type: oneOf('normal') })],
  ['user', recordOf({ name: string, type: oneOf('user') })],
  [
    'hex_color',
    recordOf({
      rgb: (value: unknown) =>
        typeof value === 'number' &&
        Number.isInteger(value) &&
        value >= 0 &&
        value <= 16777215,
      type: oneOf('hex_color')
    })
  ],
  [
    'hex_rgba_color',
    recordOf({
      rgba: (value: unknown) =>
        typeof value === 'number' &&
        Number.isInteger(value) &&
        value >= 0 &&
        value <= 4294967295,
      type: oneOf('hex_rgba_color')
    })
  ],
  [
    'hsl_color',
    recordOf({
      hue: (value: unknown) =>
        typeof value === 'number' &&
        Number.isInteger(value) &&
        value >= 0 &&
        value <= 359,
      lightness: (value: unknown) =>
        typeof value === 'number' &&
        Number.isFinite(value) &&
        value >= 0 &&
        value <= 100,
      saturation: (value: unknown) =>
        typeof value === 'number' &&
        Number.isFinite(value) &&
        value >= 0 &&
        value <= 100,
      type: oneOf('hsl_color')
    })
  ]
])

const validateStamp = recordOf({
  effects: validateStampEffects,
  kind: validateStampKind,
  literal: string
}) as (value: unknown) => value is Stamp

export const names = Object.freeze({
  BlankLine: 'traq.blank_line',
  Embedding: 'traq.embedding',
  Reference: 'traq.reference',
  Spoiler: 'traq.spoiler',
  Stamp: 'traq.stamp'
} as const)

export const definitions = Object.freeze({
  BlankLine: defineNode({
    kind: names.BlankLine,
    data: validateBlankLine,
    structure: { role: 'block', children: { kind: 'leaf' } }
  }),
  Embedding: defineNode({
    kind: names.Embedding,
    data: validateEmbedding,
    structure: { role: 'inline', children: { kind: 'leaf' } }
  }),
  Reference: defineNode({
    kind: names.Reference,
    data: validateReference,
    structure: { role: 'inline', children: { kind: 'leaf' } }
  }),
  Spoiler: defineNode({
    kind: names.Spoiler,
    data: validateSpoiler,
    structure: {
      role: 'inline',
      children: { kind: 'roles', roles: ['inline'], nonempty: false }
    }
  }),
  Stamp: defineNode({
    kind: names.Stamp,
    data: validateStamp,
    structure: { role: 'inline', children: { kind: 'leaf' } }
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
