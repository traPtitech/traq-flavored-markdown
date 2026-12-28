import {
  arrayOf,
  boolean,
  fields,
  nullable,
  oneOf,
  string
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

function validateGrammarCatalog(value: unknown): boolean {
  return ((value: unknown) =>
    fields(
      value,
      {
        groups: arrayOf(validateGroupSpec),
        orders: arrayOf(string),
        pluginExports: arrayOf(validatePluginExport),
        plugins: arrayOf(validatePluginSpec),
        rules: arrayOf(validateRuleSpec)
      },
      {}
    ))(value)
}

function validateCatalogGroupIndex(value: unknown): boolean {
  return ((value: unknown) =>
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= 4294967295)(value)
}

function validateCatalogPluginIndex(value: unknown): boolean {
  return ((value: unknown) =>
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= 4294967295)(value)
}

function validateCatalogRuleIndex(value: unknown): boolean {
  return ((value: unknown) =>
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= 4294967295)(value)
}

function validateGroupSpec(value: unknown): boolean {
  return ((value: unknown) =>
    fields(
      value,
      { name: string },
      { parent: nullable(validateCatalogGroupIndex) }
    ))(value)
}

function validateParsePhase(value: unknown): boolean {
  return oneOf('block', 'inline', 'text')(value)
}

function validatePluginExport(value: unknown): boolean {
  return ((value: unknown) =>
    fields(
      value,
      {
        group: string,
        id: validateCatalogPluginIndex,
        member: string,
        variants: arrayOf(string)
      },
      {}
    ))(value)
}

function validatePluginSpec(value: unknown): boolean {
  return ((value: unknown) =>
    fields(
      value,
      { name: string, rules: arrayOf(validateCatalogRuleIndex) },
      {
        blockPolicy: nullable(validateCatalogPluginIndex),
        group: nullable(validateCatalogGroupIndex),
        textProvider: nullable(validateCatalogPluginIndex)
      }
    ))(value)
}

function validateRuleSpec(value: unknown): boolean {
  return ((value: unknown) =>
    fields(value, { name: nullable(string), phase: validateParsePhase }, {}))(
    value
  )
}

function validateGrammarConfiguration(value: unknown): boolean {
  return ((value: unknown) =>
    fields(
      value,
      { order: string, plugins: arrayOf(validatePluginSelection) },
      {}
    ))(value)
}

function validatePluginSelection(value: unknown): boolean {
  return ((value: unknown) =>
    fields(value, { plugin: string }, { variant: nullable(string) }))(value)
}

function validateSyntaxRecords(value: unknown): boolean {
  return ((value: unknown) =>
    fields(
      value,
      {
        detached: arrayOf(validateSyntaxMarker),
        nodes: arrayOf(nullable(validateSourceSyntax))
      },
      {}
    ))(value)
}

function validateSourceSyntax(value: unknown): boolean {
  return ((value: unknown) =>
    fields(
      value,
      {
        content: arrayOf(validateSyntaxSpan),
        markers: arrayOf(validateSyntaxMarker)
      },
      {}
    ))(value)
}

function validateSyntaxMarker(value: unknown): boolean {
  return ((value: unknown) =>
    [
      (value: unknown) =>
        fields(
          value,
          { kind: oneOf('open'), spans: arrayOf(validateSyntaxSpan) },
          {}
        ),
      (value: unknown) =>
        fields(
          value,
          { kind: oneOf('close'), spans: arrayOf(validateSyntaxSpan) },
          {}
        ),
      (value: unknown) =>
        fields(
          value,
          {
            columns: (value: unknown) =>
              typeof value === 'number' &&
              Number.isInteger(value) &&
              value >= 0 &&
              value <= 4294967295,
            kind: oneOf('prefix'),
            spans: arrayOf(validateSyntaxSpan),
            text: string
          },
          {}
        ),
      (value: unknown) =>
        fields(
          value,
          { kind: oneOf('info'), spans: arrayOf(validateSyntaxSpan) },
          {}
        ),
      (value: unknown) =>
        fields(
          value,
          { kind: oneOf('separator'), spans: arrayOf(validateSyntaxSpan) },
          {}
        ),
      (value: unknown) =>
        fields(
          value,
          { kind: oneOf('definition'), spans: arrayOf(validateSyntaxSpan) },
          {}
        )
    ].filter(check => check(value)).length === 1)(value)
}

function validateSyntaxSpan(value: unknown): boolean {
  return ((value: unknown) =>
    fields(
      value,
      {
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
      },
      {}
    ))(value)
}

export const isGrammarCatalog = (value: unknown): value is GrammarCatalog =>
  validateGrammarCatalog(value)

export const isGrammarConfiguration = (
  value: unknown
): value is GrammarConfiguration => validateGrammarConfiguration(value)

export const isSyntaxRecords = (value: unknown): value is SyntaxRecords =>
  validateSyntaxRecords(value)
