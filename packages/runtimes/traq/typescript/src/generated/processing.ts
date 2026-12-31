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

const validateEmbeddedKind = oneOf(
  'user',
  'group',
  'channel',
  'file',
  'message'
)

const validateEmbeddedInfo = recordOf({
  id: string,
  raw: string,
  type: validateEmbeddedKind
})

const validateReferences = recordOf({
  channelLinks: arrayOf(string),
  embeddings: arrayOf(validateEmbeddedInfo),
  groupMentions: arrayOf(string),
  mentions: arrayOf(string)
})

const validateMessageExtraction = recordOf({
  attachments: arrayOf(string),
  citations: arrayOf(string),
  messageMarkdown: string,
  references: validateReferences
})

const validateMessageExtractorOptions = recordOf({}, { origin: string })

const validateDocumentOutput = oneOf('omit', 'plain', 'withSyntax')

const validateWhitespacePolicy = oneOf('preserve', 'collapse')

const validateSpoilerPolicy = oneOf('mask', 'reveal')

const validatePlainTextRendererOptions = recordOf(
  {},
  {
    attachmentLabel: nullable(string),
    citationLabel: nullable(string),
    lineBreaks: nullable(validateWhitespacePolicy),
    origin: string,
    spoilers: validateSpoilerPolicy,
    whitespace: validateWhitespacePolicy
  }
)

const validateDocumentProjection = taggedUnion('kind', [
  [
    'extract',
    recordOf({
      kind: oneOf('extract'),
      options: validateMessageExtractorOptions
    })
  ],
  [
    'plainText',
    recordOf({
      kind: oneOf('plainText'),
      options: validatePlainTextRendererOptions
    })
  ],
  [
    'planReferenceEmbedding',
    recordOf({ kind: oneOf('planReferenceEmbedding') })
  ],
  ['unembedReferences', recordOf({ kind: oneOf('unembedReferences') })]
])

const validateParserOptions = recordOf({
  document: validateDocumentOutput,
  jobs: arrayOf(validateDocumentProjection)
})

const validateProcessorOptions = recordOf({
  jobs: arrayOf(validateDocumentProjection)
})

const validateReferenceKind = oneOf('user', 'group', 'channel')

const validateReferenceEmbeddingPrefix = recordOf({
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
})

const validateReferenceEmbeddingTarget = recordOf({
  prefixes: arrayOf(validateReferenceEmbeddingPrefix, 1, 32),
  raw: string,
  start: (value: unknown) =>
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= 4294967295
})

const validateReferenceEmbeddingPlan = recordOf({
  targets: arrayOf(validateReferenceEmbeddingTarget)
})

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
