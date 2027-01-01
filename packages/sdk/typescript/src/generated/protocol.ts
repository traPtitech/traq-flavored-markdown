import {
  arrayOf,
  boolean,
  nullable,
  oneOf,
  recordOf,
  string,
  taggedUnion
} from '@traq-flavored-markdown/core/validation'

// Generated from Rust wire contracts. Do not edit.
/**
 * Available order and variant names travel across hosts. IDs are catalog-local.
 */
export type GrammarCatalog = {
  groups: Array<GroupSpec>
  orders: Array<string>
  pluginExports: Array<PluginExport>
  plugins: Array<PluginSpec>
  rules: Array<RuleSpec>
}

export type CatalogGroupIndex = number

export type CatalogPluginIndex = number

export type CatalogRuleIndex = number

export type GroupSpec = {
  name: string
  parent?: CatalogGroupIndex | null
}

export type ParsePhase = 'block' | 'inline' | 'text'

export type PluginExport = {
  group: string
  id: CatalogPluginIndex
  member: string
  variants: Array<string>
}

export type PluginSpec = {
  /**
   * The catalog plugin supplying block-sequence behavior.
   */
  blockPolicy?: CatalogPluginIndex | null
  group?: CatalogGroupIndex | null
  name: string
  rules: Array<CatalogRuleIndex>
  /**
   * The catalog plugin supplying ordinary-text construction.
   */
  textProvider?: CatalogPluginIndex | null
}

export type RuleSpec = {
  name: string | null
  phase: ParsePhase
}

/**
 * A portable selection. The profile fixes the order independently of registration IDs.
 */
export type GrammarConfiguration = {
  order: string
  plugins: Array<PluginSelection>
}

export type PluginSelection = {
  plugin: string
  variant?: string | null
}

export type SyntaxRecords = {
  detached: Array<SyntaxMarker>
  /**
   * Exactly one record per AST node, in preorder, including null facts.
   */
  nodes: Array<SourceSyntax | null>
}

export type SourceSyntax = {
  content: Array<SyntaxSpan>
  markers: Array<SyntaxMarker>
}

export type SyntaxMarker =
  | {
      kind: 'open'
      spans: Array<SyntaxSpan>
    }
  | {
      kind: 'close'
      spans: Array<SyntaxSpan>
    }
  | {
      columns: number
      kind: 'prefix'
      spans: Array<SyntaxSpan>
      text: string
    }
  | {
      kind: 'info'
      spans: Array<SyntaxSpan>
    }
  | {
      kind: 'separator'
      spans: Array<SyntaxSpan>
    }
  | {
      kind: 'definition'
      spans: Array<SyntaxSpan>
    }

export type SyntaxSpan = {
  end: number
  start: number
}

const validateCatalogGroupIndex = (value: unknown) =>
  typeof value === 'number' &&
  Number.isInteger(value) &&
  value >= 0 &&
  value <= 4294967295

const validateGroupSpec = recordOf(
  { name: string },
  { parent: nullable(validateCatalogGroupIndex) }
)

const validateCatalogPluginIndex = (value: unknown) =>
  typeof value === 'number' &&
  Number.isInteger(value) &&
  value >= 0 &&
  value <= 4294967295

const validatePluginExport = recordOf({
  group: string,
  id: validateCatalogPluginIndex,
  member: string,
  variants: arrayOf(string)
})

const validateCatalogRuleIndex = (value: unknown) =>
  typeof value === 'number' &&
  Number.isInteger(value) &&
  value >= 0 &&
  value <= 4294967295

const validatePluginSpec = recordOf(
  { name: string, rules: arrayOf(validateCatalogRuleIndex) },
  {
    blockPolicy: nullable(validateCatalogPluginIndex),
    group: nullable(validateCatalogGroupIndex),
    textProvider: nullable(validateCatalogPluginIndex)
  }
)

const validateParsePhase = oneOf('block', 'inline', 'text')

const validateRuleSpec = recordOf({
  name: nullable(string),
  phase: validateParsePhase
})

const validateGrammarCatalog = recordOf({
  groups: arrayOf(validateGroupSpec),
  orders: arrayOf(string),
  pluginExports: arrayOf(validatePluginExport),
  plugins: arrayOf(validatePluginSpec),
  rules: arrayOf(validateRuleSpec)
})

const validatePluginSelection = recordOf(
  { plugin: string },
  { variant: nullable(string) }
)

const validateGrammarConfiguration = recordOf({
  order: string,
  plugins: arrayOf(validatePluginSelection)
})

const validateSyntaxSpan = recordOf({
  end: (value: unknown) =>
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= 4294967295,
  start: (value: unknown) =>
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= 4294967295
})

const validateSyntaxMarker = taggedUnion('kind', [
  [
    'open',
    recordOf({ kind: oneOf('open'), spans: arrayOf(validateSyntaxSpan) })
  ],
  [
    'close',
    recordOf({ kind: oneOf('close'), spans: arrayOf(validateSyntaxSpan) })
  ],
  [
    'prefix',
    recordOf({
      columns: (value: unknown) =>
        typeof value === 'number' &&
        Number.isInteger(value) &&
        value >= 0 &&
        value <= 4294967295,
      kind: oneOf('prefix'),
      spans: arrayOf(validateSyntaxSpan),
      text: string
    })
  ],
  [
    'info',
    recordOf({ kind: oneOf('info'), spans: arrayOf(validateSyntaxSpan) })
  ],
  [
    'separator',
    recordOf({ kind: oneOf('separator'), spans: arrayOf(validateSyntaxSpan) })
  ],
  [
    'definition',
    recordOf({ kind: oneOf('definition'), spans: arrayOf(validateSyntaxSpan) })
  ]
])

const validateSourceSyntax = recordOf({
  content: arrayOf(validateSyntaxSpan),
  markers: arrayOf(validateSyntaxMarker)
})

const validateSyntaxRecords = recordOf({
  detached: arrayOf(validateSyntaxMarker),
  nodes: arrayOf(nullable(validateSourceSyntax))
})

export const isGrammarCatalog = (value: unknown): value is GrammarCatalog =>
  validateGrammarCatalog(value)

export const isGrammarConfiguration = (
  value: unknown
): value is GrammarConfiguration => validateGrammarConfiguration(value)

export const isSyntaxRecords = (value: unknown): value is SyntaxRecords =>
  validateSyntaxRecords(value)
