import type { DocumentFormat } from '../model/frame.ts'
import { lines, sourceFile } from './source.ts'

const names = ['header', 'record', 'reply'] as const
const title = (s: string) => s[0]!.toUpperCase() + s.slice(1)
const upper = (s: string) => s.replace(/[A-Z]/g, c => '_' + c).toUpperCase()
const notice = '// Generated from the binary document contract. Do not edit.'
const tag = (value: string) =>
  new DataView(new TextEncoder().encode(value).buffer).getUint32(0, true)

function fields(
  documentFormat: DocumentFormat,
  name: 'header' | 'record' | 'reply'
) {
  let size = 0
  const members = documentFormat[name].map(([key, bits]) => {
    const offset = size
    size += bits / 8
    return { key, bits, offset }
  })

  return { size, members }
}

export function goFrame(format: DocumentFormat) {
  return sourceFile(
    '// Code generated from the binary document contract. DO NOT EDIT.',
    'package contract',
    'import "encoding/binary"',
    lines(
      'const (',
      `DocumentMagic = ${tag(format.magic)}`,
      `ReplyMagic = ${tag(format.replyMagic)}`,
      `RootID = ${format.root}`,
      `ExternalSource = ${format.externalSource}`,
      `SourceText = ${format.sourceText}`,
      ')'
    ),
    `var markerKinds = [...]string{${format.markers.map(v => JSON.stringify(v)).join(',')}}`,
    'func MarkerKind(tag byte) string { if int(tag)>=len(markerKinds){return ""};return markerKinds[tag] }',
    names.map(name => {
      const { size, members } = fields(format, name)
      const type = title(name)

      return lines(
        `const ${type}Size = ${size}`,
        `type ${type} []byte`,
        members.map(({ key, bits, offset }) =>
          lines(
            `func (b ${type}) ${title(key)}() uint${bits} {return binary.LittleEndian.Uint${bits}(b[${offset}:])}`,
            `func (b ${type}) Set${title(key)}(v uint${bits}) {binary.LittleEndian.PutUint${bits}(b[${offset}:],v)}`
          )
        )
      )
    })
  )
}

export function tsFrame(format: DocumentFormat) {
  return sourceFile(
    notice,
    lines(
      `export const magic = ${tag(format.magic)}`,
      `export const replyMagic = ${tag(format.replyMagic)}`,
      `export const root = ${format.root}`,
      `export const external = ${format.externalSource}`,
      `export const sourceText = ${format.sourceText}`,
      `export const markers = ${JSON.stringify(format.markers)} as const`
    ),
    names.map(name => {
      const { size, members } = fields(format, name)

      return lines(
        `export const ${name} = {`,
        `size: ${size},`,
        members.map(({ key, bits, offset }) =>
          lines(
            `${key}: (v:DataView,at=0)=>v.getUint${bits}(at+${offset},true),`,
            `set${title(key)}: (v:DataView,n:number)=>v.setUint${bits}(${offset},n,true),`
          )
        ),
        '}'
      )
    })
  )
}

export function kotlinFrame(format: DocumentFormat) {
  return sourceFile(
    lines(notice, 'package jp.traq.markdown.sdk.internal'),
    'import jp.traq.markdown.sdk.SyntaxMarkerKind',
    lines(
      `internal const val MAGIC = ${tag(format.magic)}`,
      `internal const val REPLY_MAGIC = ${tag(format.replyMagic)}`,
      `internal const val ROOT = ${format.root}`,
      `internal const val EXTERNAL_SOURCE = ${format.externalSource | 0}`,
      `internal const val SOURCE_TEXT = ${format.sourceText}`,
      'internal val markers = listOf(',
      format.markers.map(m => `    SyntaxMarkerKind.${upper(m)},`),
      ')'
    ),
    names.map(name => {
      const { size, members } = fields(format, name)
      return lines(
        `internal object ${title(name)} {`,
        `    const val SIZE = ${size}`,
        members.map(
          ({ key, bits, offset }) =>
            `    val ${key} = FrameField(${offset}, ${bits / 8})`
        ),
        '}'
      )
    })
  )
}
