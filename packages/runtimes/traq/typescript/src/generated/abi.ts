// Generated from the Rust processing ABI. Do not edit.

export const wasmContractId =
  'e160f0345b1e62f0ebdbd78dbcec027a59b80f031e39c5a1dc0cd0f9b66e3a82'

export const processingLimits = Object.freeze({
  originBytes: 2048,
  projectionJobs: 256
} as const)

export const operations = Object.freeze({
  configureProcessor: {
    name: 'configureProcessor',
    native: true,
    export: 'configure_processor',
    input: 'json',
    params: [],
    result: 'configuration',
    configuration: true,
    requestSchema: 'ProcessorOptions'
  },
  dropParser: {
    name: 'dropParser',
    native: false,
    export: 'drop_parser',
    input: 'text',
    params: ['i32'],
    result: 'configuration',
    configuration: true
  },
  parsePrepared: {
    name: 'parsePrepared',
    native: true,
    export: 'parse_prepared',
    input: 'text',
    params: ['i32', 'i32'],
    result: 'processing',
    configuration: false,
    projections: {
      extract: {
        result: 'MessageExtraction',
        options: 'MessageExtractorOptions'
      },
      plainText: { result: 'Text', options: 'PlainTextRendererOptions' },
      planReferenceEmbedding: { result: 'ReferenceEmbeddingPlan' },
      unembedReferences: { result: 'Text' }
    }
  },
  prepareParser: {
    name: 'prepareParser',
    native: true,
    export: 'prepare_parser',
    input: 'json',
    params: ['i32'],
    result: 'configuration',
    configuration: true,
    requestSchema: 'ParserOptions'
  },
  process: {
    name: 'process',
    native: true,
    export: 'process',
    input: 'document',
    params: [],
    result: 'processing',
    configuration: false,
    projections: {
      extract: {
        result: 'MessageExtraction',
        options: 'MessageExtractorOptions'
      },
      plainText: { result: 'Text', options: 'PlainTextRendererOptions' },
      planReferenceEmbedding: { result: 'ReferenceEmbeddingPlan' },
      unembedReferences: { result: 'Text' }
    }
  }
} as const)

export const processingExtension = Object.freeze({
  name: 'traq.processing',
  id: 'b7dd947e1f9bb44c6eb0b3bf81b4ae6da7f9dbe0f124fbc535a83015837be907',
  exports: {
    configure_processor: { params: [], results: ['i32'] },
    drop_parser: { params: ['i32'], results: ['i32'] },
    parse_prepared: { params: ['i32', 'i32'], results: ['i32'] },
    prepare_parser: { params: ['i32'], results: ['i32'] },
    process: { params: [], results: ['i32'] }
  }
} as const)
