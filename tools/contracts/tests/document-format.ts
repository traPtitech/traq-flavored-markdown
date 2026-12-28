import type { DocumentFormat } from '../model/frame.ts'

/** Wire fixture independent of the current Rust exporter. */
export const documentFormat = {
  magic: 'TFMB',
  replyMagic: 'TFMR',
  byteOrder: 'little',
  integer: 'uleb128-u32',
  float: 'ieee754-f64',
  root: 0xffff,
  externalSource: 0xffffffff,
  sourceText: 1,
  maxLayoutDepth: 32,
  maxLayoutKinds: 65_536,
  header: [
    ['magic', 32],
    ['count', 32],
    ['payload', 32],
    ['source', 32]
  ],
  reply: [
    ['magic', 32],
    ['document', 32],
    ['syntax', 32],
    ['results', 32]
  ],
  record: [
    ['kind', 16],
    ['parent', 16],
    ['end', 16],
    ['flags', 16],
    ['startByte', 32],
    ['endByte', 32],
    ['offset', 32]
  ],
  markers: ['open', 'close', 'prefix', 'info', 'separator', 'definition'],
  sections: ['records', 'payload', 'source'],
  replySections: ['document', 'syntax', 'results']
} as const satisfies DocumentFormat
