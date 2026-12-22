import {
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

export type GroupId = number

export type GroupSpec = {
  name: string
  parent?: GroupId | null
}

export type ParsePhase = 'block' | 'inline' | 'text'

export type PluginExport = {
  group: string
  id: PluginId
  member: string
  variants: Array<string>
}

export type PluginId = number

export type PluginSpec = {
  /**
   * The catalog plugin supplying block-sequence behavior.
   */
  blockPolicy?: PluginId | null
  group?: GroupId | null
  name: string
  rules: Array<RuleId>
  /**
   * The catalog plugin supplying ordinary-text construction.
   */
  textProvider?: PluginId | null
}

export type RuleId = number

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

export type SyntaxMarker = {
  columns?: number | null
  kind: SyntaxMarkerKind
  spans: Array<SyntaxSpan>
  text?: string | null
}

export type SyntaxMarkerKind =
  'open' | 'close' | 'prefix' | 'info' | 'separator' | 'definition'

export type SyntaxSpan = {
  end: number
  start: number
}

function validateGrammarCatalog(value: unknown): boolean {
  return ((value: unknown) =>
    fields(
      value,
      {
        groups: (value: unknown) =>
          Array.isArray(value) && value.every(validateGroupSpec),
        orders: (value: unknown) => Array.isArray(value) && value.every(string),
        pluginExports: (value: unknown) =>
          Array.isArray(value) && value.every(validatePluginExport),
        plugins: (value: unknown) =>
          Array.isArray(value) && value.every(validatePluginSpec),
        rules: (value: unknown) =>
          Array.isArray(value) && value.every(validateRuleSpec)
      },
      {}
    ))(value)
}

function validateGroupId(value: unknown): boolean {
  return ((value: unknown) =>
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= 4294967295)(value)
}

function validateGroupSpec(value: unknown): boolean {
  return ((value: unknown) =>
    fields(value, { name: string }, { parent: nullable(validateGroupId) }))(
    value
  )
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
        id: validatePluginId,
        member: string,
        variants: (value: unknown) =>
          Array.isArray(value) && value.every(string)
      },
      {}
    ))(value)
}

function validatePluginId(value: unknown): boolean {
  return ((value: unknown) =>
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= 4294967295)(value)
}

function validatePluginSpec(value: unknown): boolean {
  return ((value: unknown) =>
    fields(
      value,
      {
        name: string,
        rules: (value: unknown) =>
          Array.isArray(value) && value.every(validateRuleId)
      },
      {
        blockPolicy: nullable(validatePluginId),
        group: nullable(validateGroupId),
        textProvider: nullable(validatePluginId)
      }
    ))(value)
}

function validateRuleId(value: unknown): boolean {
  return ((value: unknown) =>
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= 4294967295)(value)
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
      {
        order: string,
        plugins: (value: unknown) =>
          Array.isArray(value) && value.every(validatePluginSelection)
      },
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
        detached: (value: unknown) =>
          Array.isArray(value) && value.every(validateSyntaxMarker),
        nodes: (value: unknown) =>
          Array.isArray(value) && value.every(nullable(validateSourceSyntax))
      },
      {}
    ))(value)
}

function validateSourceSyntax(value: unknown): boolean {
  return ((value: unknown) =>
    fields(
      value,
      {
        content: (value: unknown) =>
          Array.isArray(value) && value.every(validateSyntaxSpan),
        markers: (value: unknown) =>
          Array.isArray(value) && value.every(validateSyntaxMarker)
      },
      {}
    ))(value)
}

function validateSyntaxMarker(value: unknown): boolean {
  return ((value: unknown) =>
    fields(
      value,
      {
        kind: validateSyntaxMarkerKind,
        spans: (value: unknown) =>
          Array.isArray(value) && value.every(validateSyntaxSpan)
      },
      {
        columns: nullable(
          (value: unknown) =>
            typeof value === 'number' &&
            Number.isInteger(value) &&
            value >= 0 &&
            value <= 4294967295
        ),
        text: nullable(string)
      }
    ))(value)
}

function validateSyntaxMarkerKind(value: unknown): boolean {
  return oneOf(
    'open',
    'close',
    'prefix',
    'info',
    'separator',
    'definition'
  )(value)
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
