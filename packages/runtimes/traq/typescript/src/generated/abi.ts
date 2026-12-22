// Generated from the Rust processing ABI. Do not edit.

export const wasmContractId =
  '008de2b71b011d47bb11cd8956ec418ae31ed4c6bd3c7953eead97d8fc947330'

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
  id: '9757244b9f113d53efa717808392bc83a6f837ea0fd5b6dfae65da30b4d37475',
  exports: {
    configure_extractor: { params: [], results: ['i32'] },
    configure_renderer: { params: [], results: ['i32'] },
    drop_parser: { params: ['i32'], results: ['i32'] },
    extract: { params: [], results: ['i32'] },
    parse_prepared: { params: ['i32', 'i32'], results: ['i32'] },
    prepare_parser: { params: ['i32'], results: ['i32'] },
    project_document: { params: ['i32'], results: ['i32'] },
    render: { params: [], results: ['i32'] }
  }
} as const)
