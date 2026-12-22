// Generated from the Rust processing ABI. Do not edit.

export const wasmContractId =
  '5ac663962a6ee1392a0c67bddb4b9ba49fd9b4a6104816c15ec02765f2bb55e3'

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
  extract: {
    name: 'extract',
    export: 'extract',
    input: 'document',
    params: [],
    result: 'extraction',
    configuration: false,
    responseSchema: 'MessageExtraction'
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
  id: '3cac7786aa7a0c4b94d8f7d8972bbf610a51601ecc46430fab22783a59f75540',
  exports: {
    configure_extractor: { params: [], results: ['i32'] },
    configure_renderer: { params: [], results: ['i32'] },
    extract: { params: [], results: ['i32'] },
    project_document: { params: ['i32'], results: ['i32'] },
    render: { params: [], results: ['i32'] }
  }
} as const)
