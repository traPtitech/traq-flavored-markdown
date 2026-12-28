import { isDeepStrictEqual } from 'node:util'

import { integer, invalid, positive, record, string, strings } from './input.ts'

type Member = readonly [key: string, bits: 16 | 32]

export interface DocumentFormat {
  magic: string
  replyMagic: string
  byteOrder: 'little'
  integer: 'uleb128-u32'
  float: 'ieee754-f64'
  root: number
  externalSource: number
  sourceText: number
  maxLayoutDepth: number
  maxLayoutKinds: number
  header: readonly Member[]
  record: readonly Member[]
  reply: readonly Member[]
  markers: readonly string[]
  sections: readonly string[]
  replySections: readonly string[]
}

function magic(value: unknown, path: string): string {
  const tag = string(value, path)
  if (!/^[\x20-\x7e]{4}$/.test(tag)) invalid(path)
  return tag
}

function unsigned(value: unknown, max: number, path: string): number {
  const result = integer(value, path)
  if (result > max) invalid(path)
  return result
}

function members(value: unknown, path: string): Member[] {
  if (!Array.isArray(value) || !value.length) invalid(path)
  const seen = new Set<string>()

  return value.map((field, index) => {
    const location = path + '[' + index + ']'
    if (!Array.isArray(field) || field.length !== 2) invalid(location)

    const [key, bits] = field
    if (
      typeof key !== 'string' ||
      !/^[a-z][a-zA-Z0-9]*$/.test(key) ||
      seen.has(key) ||
      (bits !== 16 && bits !== 32)
    ) {
      invalid(location)
    }

    seen.add(key)
    return [key, bits]
  })
}

/** Host codecs implement these encodings and section orders. Field positions come from Rust. */
export function parseDocumentFormat(value: unknown): DocumentFormat {
  const path = '$.documentFormat'
  const input = record(value, path)
  if (input.byteOrder !== 'little') invalid(path + '.byteOrder')
  if (input.integer !== 'uleb128-u32') invalid(path + '.integer')
  if (input.float !== 'ieee754-f64') invalid(path + '.float')

  const documentTag = magic(input.magic, path + '.magic')
  const replyTag = magic(input.replyMagic, path + '.replyMagic')
  if (documentTag === replyTag) invalid(path + '.replyMagic')

  const sections = strings(input.sections, path + '.sections')
  const replySections = strings(input.replySections, path + '.replySections')
  if (!isDeepStrictEqual(sections, ['records', 'payload', 'source'])) {
    invalid(path + '.sections')
  }

  if (!isDeepStrictEqual(replySections, ['document', 'syntax', 'results'])) {
    invalid(path + '.replySections')
  }

  const markers = strings(input.markers, path + '.markers')
  if (
    !markers.length ||
    markers.length > 256 ||
    new Set(markers).size !== markers.length ||
    markers.some(name => !/^[a-z][a-zA-Z0-9]*$/.test(name))
  ) {
    invalid(path + '.markers')
  }

  const recordFields = members(input.record, path + '.record')
  const kind = recordFields.find(([name]) => name === 'kind')
  if (kind?.[1] !== 16) invalid(path + '.record')
  const maxLayoutKinds = 2 ** kind[1]
  if (input.maxLayoutKinds !== maxLayoutKinds) invalid(path + '.maxLayoutKinds')

  return {
    magic: documentTag,
    replyMagic: replyTag,
    byteOrder: input.byteOrder,
    integer: input.integer,
    float: input.float,
    root: unsigned(input.root, 0xffff, path + '.root'),
    externalSource: unsigned(
      input.externalSource,
      0xffffffff,
      path + '.externalSource'
    ),
    sourceText: unsigned(input.sourceText, 0xffff, path + '.sourceText'),
    header: members(input.header, path + '.header'),
    record: recordFields,
    maxLayoutDepth: positive(input.maxLayoutDepth, path + '.maxLayoutDepth'),
    maxLayoutKinds,
    reply: members(input.reply, path + '.reply'),
    sections,
    replySections,
    markers
  }
}
