import {
  arrayOf,
  boolean,
  fields,
  nullable,
  oneOf,
  string
} from '@traq-flavored-markdown/core/validation'

// Generated from Rust wire contracts. Do not edit.
export type MessageExtraction = {
  attachments: Array<string>
  citations: Array<string>
  messageMarkdown: string
  references: References
}

export type EmbeddedInfo = {
  id: string
  raw: string
  type: EmbeddedKind
}

export type EmbeddedKind = 'user' | 'group' | 'channel' | 'file' | 'message'

export type References = {
  channelLinks: Array<string>
  embeddings: Array<EmbeddedInfo>
  groupMentions: Array<string>
  mentions: Array<string>
}

export type MessageExtractorOptions = {
  /**
   * Origin used to recognize traQ file/message URLs; empty leaves URLs as text.
   */
  origin?: string
}

export type ParserOptions = {
  document: DocumentOutput
  jobs: Array<DocumentProjection>
}

export type DocumentOutput = 'omit' | 'plain' | 'withSyntax'

export type DocumentProjection =
  | {
      kind: 'extract'
      options: MessageExtractorOptions
    }
  | {
      kind: 'plainText'
      options: PlainTextRendererOptions
    }
  | {
      kind: 'planReferenceEmbedding'
    }
  | {
      kind: 'unembedReferences'
    }

export type PlainTextRendererOptions = {
  attachmentLabel?: string | null
  citationLabel?: string | null
  /**
   * Inherits `whitespace` when omitted.
   */
  lineBreaks?: WhitespacePolicy | null
  origin?: string
  spoilers?: SpoilerPolicy
  whitespace?: WhitespacePolicy
}

export type SpoilerPolicy = 'mask' | 'reveal'

export type WhitespacePolicy = 'preserve' | 'collapse'

export type ProcessorOptions = {
  jobs: Array<DocumentProjection>
}

export type ReferenceEmbeddingPlan = {
  targets: Array<ReferenceEmbeddingTarget>
}

export type ReferenceEmbeddingPrefix = {
  count: number
  end: number
  kinds: Array<ReferenceKind>
  name: string
}

export type ReferenceEmbeddingTarget = {
  prefixes: Array<ReferenceEmbeddingPrefix>
  raw: string
  start: number
}

export type ReferenceKind = 'user' | 'group' | 'channel'

function validateMessageExtraction(value: unknown): boolean {
  return ((value: unknown) =>
    fields(
      value,
      {
        attachments: arrayOf(string),
        citations: arrayOf(string),
        messageMarkdown: string,
        references: validateReferences
      },
      {}
    ))(value)
}

function validateEmbeddedInfo(value: unknown): boolean {
  return ((value: unknown) =>
    fields(value, { id: string, raw: string, type: validateEmbeddedKind }, {}))(
    value
  )
}

function validateEmbeddedKind(value: unknown): boolean {
  return oneOf('user', 'group', 'channel', 'file', 'message')(value)
}

function validateReferences(value: unknown): boolean {
  return ((value: unknown) =>
    fields(
      value,
      {
        channelLinks: arrayOf(string),
        embeddings: arrayOf(validateEmbeddedInfo),
        groupMentions: arrayOf(string),
        mentions: arrayOf(string)
      },
      {}
    ))(value)
}

function validateMessageExtractorOptions(value: unknown): boolean {
  return ((value: unknown) => fields(value, {}, { origin: string }))(value)
}

function validateParserOptions(value: unknown): boolean {
  return ((value: unknown) =>
    fields(
      value,
      {
        document: validateDocumentOutput,
        jobs: arrayOf(validateDocumentProjection)
      },
      {}
    ))(value)
}

function validateDocumentOutput(value: unknown): boolean {
  return oneOf('omit', 'plain', 'withSyntax')(value)
}

function validateDocumentProjection(value: unknown): boolean {
  return ((value: unknown) =>
    [
      (value: unknown) =>
        fields(
          value,
          { kind: oneOf('extract'), options: validateMessageExtractorOptions },
          {}
        ),
      (value: unknown) =>
        fields(
          value,
          {
            kind: oneOf('plainText'),
            options: validatePlainTextRendererOptions
          },
          {}
        ),
      (value: unknown) =>
        fields(value, { kind: oneOf('planReferenceEmbedding') }, {}),
      (value: unknown) =>
        fields(value, { kind: oneOf('unembedReferences') }, {})
    ].filter(check => check(value)).length === 1)(value)
}

function validatePlainTextRendererOptions(value: unknown): boolean {
  return ((value: unknown) =>
    fields(
      value,
      {},
      {
        attachmentLabel: nullable(string),
        citationLabel: nullable(string),
        lineBreaks: nullable(validateWhitespacePolicy),
        origin: string,
        spoilers: validateSpoilerPolicy,
        whitespace: validateWhitespacePolicy
      }
    ))(value)
}

function validateSpoilerPolicy(value: unknown): boolean {
  return oneOf('mask', 'reveal')(value)
}

function validateWhitespacePolicy(value: unknown): boolean {
  return oneOf('preserve', 'collapse')(value)
}

function validateProcessorOptions(value: unknown): boolean {
  return ((value: unknown) =>
    fields(value, { jobs: arrayOf(validateDocumentProjection) }, {}))(value)
}

function validateReferenceEmbeddingPlan(value: unknown): boolean {
  return ((value: unknown) =>
    fields(value, { targets: arrayOf(validateReferenceEmbeddingTarget) }, {}))(
    value
  )
}

function validateReferenceEmbeddingPrefix(value: unknown): boolean {
  return ((value: unknown) =>
    fields(
      value,
      {
        count: (value: unknown) =>
          typeof value === 'number' &&
          Number.isInteger(value) &&
          value >= 1 &&
          value <= 32,
        end: (value: unknown) =>
          typeof value === 'number' &&
          Number.isInteger(value) &&
          value >= 0 &&
          value <= 4294967295,
        kinds: arrayOf(validateReferenceKind, 1, 2),
        name: string
      },
      {}
    ))(value)
}

function validateReferenceEmbeddingTarget(value: unknown): boolean {
  return ((value: unknown) =>
    fields(
      value,
      {
        prefixes: arrayOf(validateReferenceEmbeddingPrefix, 1, 32),
        raw: string,
        start: (value: unknown) =>
          typeof value === 'number' &&
          Number.isInteger(value) &&
          value >= 0 &&
          value <= 4294967295
      },
      {}
    ))(value)
}

function validateReferenceKind(value: unknown): boolean {
  return oneOf('user', 'group', 'channel')(value)
}

export const isMessageExtraction = (
  value: unknown
): value is MessageExtraction => validateMessageExtraction(value)

export const isMessageExtractorOptions = (
  value: unknown
): value is MessageExtractorOptions => validateMessageExtractorOptions(value)

export const isParserOptions = (value: unknown): value is ParserOptions =>
  validateParserOptions(value)

export const isPlainTextRendererOptions = (
  value: unknown
): value is PlainTextRendererOptions => validatePlainTextRendererOptions(value)

export const isProcessorOptions = (value: unknown): value is ProcessorOptions =>
  validateProcessorOptions(value)

export const isReferenceEmbeddingPlan = (
  value: unknown
): value is ReferenceEmbeddingPlan => validateReferenceEmbeddingPlan(value)
