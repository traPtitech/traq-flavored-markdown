// Generated from the projection contract. Do not edit.

export const documentModes = {
  omit: 'omit',
  plain: 'plain',
  withSyntax: 'withSyntax'
} as const

export type DocumentOutput = keyof typeof documentModes

export const projectionRoles = {
  prepareParser: { input: 'json', params: ['i32'], result: 'configuration' },
  parsePrepared: {
    input: 'text',
    params: ['i32', 'i32'],
    result: 'processing'
  },
  dropParser: { input: 'text', params: ['i32'], result: 'configuration' },
  configureProcessor: { input: 'json', params: [], result: 'configuration' },
  process: { input: 'document', params: [], result: 'processing' }
} as const
