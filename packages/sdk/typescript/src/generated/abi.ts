import {
  arrayOf,
  boolean,
  fields,
  nullable,
  oneOf,
  string
} from '@traq-flavored-markdown/core/validation'

// Generated from the Rust ABI contract. Do not edit.
export type WireError = {
  actual?: number | null
  code: ErrorCode
  limit?: number | null
  message: string
  nodePath?: Array<number> | null
  offset?: number | null
  path?: string | null
  payloadType?: string | null
  phase?: ParsePhase | null
  resource?: string | null
  rule?: string | null
  span?: ErrorSpan | null
}

export type ErrorCode =
  | 'invalid_utf8'
  | 'invalid_request'
  | 'invalid_grammar'
  | 'invalid_rule_output'
  | 'invalid_edit'
  | 'invalid_document'
  | 'missing_syntax'
  | 'invalid_mode'
  | 'not_configured'
  | 'resource_limit'
  | 'internal_error'

export type ErrorSpan = {
  end: number
  start: number
}

export type ParsePhase = 'block' | 'inline' | 'text'

function validateWireError(value: unknown): boolean {
  return ((value: unknown) =>
    fields(
      value,
      { code: validateErrorCode, message: string },
      {
        actual: nullable(
          (value: unknown) =>
            typeof value === 'number' &&
            Number.isInteger(value) &&
            value >= 0 &&
            value <= 4294967295
        ),
        limit: nullable(
          (value: unknown) =>
            typeof value === 'number' &&
            Number.isInteger(value) &&
            value >= 0 &&
            value <= 4294967295
        ),
        nodePath: nullable(
          arrayOf(
            (value: unknown) =>
              typeof value === 'number' &&
              Number.isInteger(value) &&
              value >= 0 &&
              value <= 4294967295
          )
        ),
        offset: nullable(
          (value: unknown) =>
            typeof value === 'number' &&
            Number.isInteger(value) &&
            value >= 0 &&
            value <= 4294967295
        ),
        path: nullable(string),
        payloadType: nullable(string),
        phase: nullable(validateParsePhase),
        resource: nullable(string),
        rule: nullable(string),
        span: nullable(validateErrorSpan)
      }
    ))(value)
}

function validateErrorCode(value: unknown): boolean {
  return oneOf(
    'invalid_utf8',
    'invalid_request',
    'invalid_grammar',
    'invalid_rule_output',
    'invalid_edit',
    'invalid_document',
    'missing_syntax',
    'invalid_mode',
    'not_configured',
    'resource_limit',
    'internal_error'
  )(value)
}

function validateErrorSpan(value: unknown): boolean {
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

function validateParsePhase(value: unknown): boolean {
  return oneOf('block', 'inline', 'text')(value)
}

export const isWireError = (value: unknown): value is WireError =>
  validateWireError(value)

export const parseModes = Object.freeze({ document: 0, inline: 1 } as const)

export const operations = Object.freeze({
  configureGrammar: {
    name: 'configureGrammar',
    native: true,
    export: 'configure_grammar',
    input: 'json',
    params: [],
    result: 'configuration',
    configuration: true,
    requestSchema: 'GrammarConfiguration'
  },
  parse: {
    name: 'parse',
    native: true,
    export: 'parse',
    input: 'text',
    params: ['i32'],
    result: 'document',
    configuration: false
  },
  parseWithSyntax: {
    name: 'parseWithSyntax',
    native: true,
    export: 'parse_with_syntax',
    input: 'text',
    params: ['i32'],
    result: 'syntax',
    configuration: false,
    responseSchema: 'SyntaxRecords'
  }
} as const)

export const abiExports = Object.freeze({
  configure_grammar: { params: [], results: ['i32'] },
  contract_len: { params: [], results: ['i32'] },
  contract_ptr: { params: [], results: ['i32'] },
  input_ptr: { params: ['i32'], results: ['i32'] },
  output_ptr: { params: [], results: ['i32'] },
  parse: { params: ['i32'], results: ['i32'] },
  parse_with_syntax: { params: ['i32'], results: ['i32'] }
} as const)
