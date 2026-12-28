// Generated from the Rust processing ABI. Do not edit.

export const wasmContractId =
  '2725f7f76467cee073938d460230ee2f0c52622745dd13bfa24f709a34caf604'

export const processingLimits = Object.freeze({
  originBytes: 2048,
  projectionJobs: 256
} as const)

export const operations = Object.freeze({
  configureExtractor: {
    name: 'configureExtractor',
    export: 'configure_extractor',
    input: 'json',
    params: [],
    result: 'configuration',
    configuration: true,
    requestSchema: 'MessageExtractorOptions'
  },
  configureProcessor: {
    name: 'configureProcessor',
    export: 'configure_processor',
    input: 'json',
    params: [],
    result: 'configuration',
    configuration: true,
    requestSchema: 'ProjectionOptions'
  },
  configureRenderer: {
    name: 'configureRenderer',
    export: 'configure_renderer',
    input: 'json',
    params: [],
    result: 'configuration',
    configuration: true,
    requestSchema: 'PlainTextRendererOptions'
  },
  dropParser: {
    name: 'dropParser',
    export: 'drop_parser',
    input: 'text',
    params: ['i32'],
    result: 'configuration',
    configuration: true
  },
  extract: {
    name: 'extract',
    export: 'extract',
    input: 'document',
    params: [],
    result: 'extraction',
    configuration: false,
    responseSchema: 'MessageExtraction'
  },
  parsePrepared: {
    name: 'parsePrepared',
    export: 'parse_prepared',
    input: 'text',
    params: ['i32', 'i32'],
    result: 'processing',
    configuration: false,
    projectionResponses: {
      extract: 'MessageExtraction',
      plainText: 'Text',
      planReferenceEmbedding: 'ReferenceEmbeddingPlan',
      unembedReferences: 'Text'
    }
  },
  prepareParser: {
    name: 'prepareParser',
    export: 'prepare_parser',
    input: 'json',
    params: ['i32'],
    result: 'configuration',
    configuration: true,
    requestSchema: 'ProjectionOptions'
  },
  process: {
    name: 'process',
    export: 'process',
    input: 'document',
    params: [],
    result: 'processing',
    configuration: false,
    projectionResponses: {
      extract: 'MessageExtraction',
      plainText: 'Text',
      planReferenceEmbedding: 'ReferenceEmbeddingPlan',
      unembedReferences: 'Text'
    }
  },
  projectDocument: {
    name: 'projectDocument',
    export: 'project_document',
    input: 'json',
    params: ['i32'],
    result: 'processing',
    configuration: false,
    requestSchema: 'DocumentProjections',
    projectionResponses: {
      extract: 'MessageExtraction',
      plainText: 'Text',
      planReferenceEmbedding: 'ReferenceEmbeddingPlan',
      unembedReferences: 'Text'
    }
  },
  render: {
    name: 'render',
    export: 'render',
    input: 'document',
    params: [],
    result: 'text',
    configuration: false
  }
} as const)

export const processingExtension = Object.freeze({
  name: 'traq.processing',
  id: '731efb302c233382a8f0967684abd1930483eb189eebcbe81a3c51211d92b9af',
  exports: {
    configure_extractor: { params: [], results: ['i32'] },
    configure_processor: { params: [], results: ['i32'] },
    configure_renderer: { params: [], results: ['i32'] },
    drop_parser: { params: ['i32'], results: ['i32'] },
    extract: { params: [], results: ['i32'] },
    parse_prepared: { params: ['i32', 'i32'], results: ['i32'] },
    prepare_parser: { params: ['i32'], results: ['i32'] },
    process: { params: [], results: ['i32'] },
    project_document: { params: ['i32'], results: ['i32'] },
    render: { params: [], results: ['i32'] }
  }
} as const)
