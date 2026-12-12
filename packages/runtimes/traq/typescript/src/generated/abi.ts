// Generated from the Rust processing ABI. Do not edit.

export const operations = Object.freeze({
  configureExtractor: {
    name: 'configureExtractor',
    export: 'configure_extractor',
    input: 'json',
    params: [],
    result: 'configuration',
    configuration: true,
    requestSchema: 'ExtractorOptions'
  },
  configureProcessor: {
    name: 'configureProcessor',
    export: 'configure_processor',
    input: 'json',
    params: [],
    result: 'configuration',
    configuration: true,
    requestSchema: 'ProcessorConfiguration'
  },
  configureRenderer: {
    name: 'configureRenderer',
    export: 'configure_renderer',
    input: 'json',
    params: [],
    result: 'configuration',
    configuration: true,
    requestSchema: 'PlainTextOptions'
  },
  extract: {
    name: 'extract',
    export: 'extract',
    input: 'document',
    params: [],
    result: 'extraction',
    configuration: false,
    responseSchema: 'Extraction'
  },
  process: {
    name: 'process',
    export: 'process',
    input: 'text',
    params: ['i32'],
    result: 'processing',
    configuration: false,
    responseSchema: 'ProcessingResult'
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
  id: 'b776fd867ffdb459d9b1ede7ed7c458aae5d8738d1c4018f81fd03512f59f2d8',
  exports: {
    configure_extractor: { params: [], results: ['i32'] },
    configure_processor: { params: [], results: ['i32'] },
    configure_renderer: { params: [], results: ['i32'] },
    extract: { params: [], results: ['i32'] },
    process: { params: ['i32'], results: ['i32'] },
    render: { params: [], results: ['i32'] }
  }
} as const)
