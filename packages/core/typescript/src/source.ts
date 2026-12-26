import { utf8ByteLength } from './boundary.js'
import { SourceEditError } from './errors.js'
import type { Span } from './tree.js'

export interface SourceEdit {
  span: Span
  text: string
}

const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })

/** Original text addressed by UTF-8 bytes. Decoding always preserves BOM characters. */
export class SourceText {
  readonly text: string
  readonly byteLength: number
  #bytes: Uint8Array
  #offsetCache?: { utf8ToUtf16: Int32Array; utf16ToUtf8: Int32Array }

  constructor(text: string) {
    if (typeof text !== 'string') throw new TypeError('Expected source string')

    utf8ByteLength(text)
    this.#bytes = encoder.encode(text)
    this.text = text
    this.byteLength = this.#bytes.length
    Object.freeze(this)
  }

  isBoundary(offset: number): boolean {
    if (!Number.isSafeInteger(offset) || offset < 0) return false
    if (offset === this.byteLength) return true

    const byte = this.#bytes[offset]
    return byte !== undefined && (byte & 0xc0) !== 0x80
  }

  #validSpan(span: Span): boolean {
    return (
      !!span &&
      span.start <= span.end &&
      this.isBoundary(span.start) &&
      this.isBoundary(span.end)
    )
  }

  assertSpan(span: Span): void {
    if (!this.#validSpan(span)) throw new TypeError('Invalid source UTF-8 span')
  }

  slice(span: Span): string {
    this.assertSpan(span)
    return decoder.decode(this.#bytes.subarray(span.start, span.end))
  }

  /** A copy for transport; callers cannot mutate this source's backing bytes. */
  bytes(): Uint8Array {
    return this.#bytes.slice()
  }

  /** Convert an original UTF-8 byte boundary to a JavaScript string offset. */
  utf16Offset(byteOffset: number): number {
    if (!this.isBoundary(byteOffset)) {
      throw new TypeError('Invalid source UTF-8 offset')
    }

    const result = this.#offsets().utf8ToUtf16[byteOffset]
    if (result === undefined || result < 0) {
      throw new TypeError('Invalid source UTF-8 offset')
    }

    return result
  }

  /** Convert a JavaScript offset, rejecting positions inside surrogate pairs. */
  byteOffset(utf16Offset: number): number {
    if (
      !Number.isSafeInteger(utf16Offset) ||
      utf16Offset < 0 ||
      utf16Offset > this.text.length
    ) {
      throw new TypeError('Invalid source UTF-16 offset')
    }

    const result = this.#offsets().utf16ToUtf8[utf16Offset]
    if (result === undefined || result < 0) {
      throw new TypeError('Invalid source UTF-16 boundary')
    }

    return result
  }

  utf16Range(span: Span) {
    this.assertSpan(span)
    return {
      from: this.utf16Offset(span.start),
      to: this.utf16Offset(span.end)
    }
  }

  byteSpan({ from, to }: { from: number; to: number }): Span {
    if (from > to) throw new TypeError('Invalid source UTF-16 range')

    return { start: this.byteOffset(from), end: this.byteOffset(to) }
  }

  #offsets() {
    if (this.#offsetCache) return this.#offsetCache

    const utf8ToUtf16 = new Int32Array(this.byteLength + 1).fill(-1)
    const utf16ToUtf8 = new Int32Array(this.text.length + 1).fill(-1)
    let byte = 0
    let unit = 0
    utf8ToUtf16[0] = 0
    utf16ToUtf8[0] = 0

    for (const character of this.text) {
      const code = character.charCodeAt(0)
      byte +=
        character.length === 2 ? 4 : code < 0x80 ? 1 : code < 0x800 ? 2 : 3
      unit += character.length
      utf8ToUtf16[byte] = unit
      utf16ToUtf8[unit] = byte
    }

    this.#offsetCache = { utf8ToUtf16, utf16ToUtf8 }
    return this.#offsetCache
  }

  /** Apply ordered, disjoint byte edits while preserving all other source bytes. */
  replace(edits: Iterable<SourceEdit>): string {
    let position = 0
    let index = 0
    const output: string[] = []

    for (const edit of edits) {
      const span = edit?.span
      const text = edit?.text

      if (!this.#validSpan(span)) {
        throw new SourceEditError(
          'Invalid source UTF-8 span',
          'invalid_edit',
          index,
          span
        )
      }

      if (span.start < position) {
        throw new SourceEditError(
          'Overlapping or unordered source edits',
          'invalid_edit',
          index,
          span
        )
      }

      if (typeof text !== 'string') {
        throw new SourceEditError(
          'Invalid replacement text',
          'invalid_edit',
          index,
          span
        )
      }

      if (!text.isWellFormed()) {
        throw new SourceEditError(
          'Replacement text contains an unpaired surrogate',
          'invalid_utf8',
          index,
          span
        )
      }

      output.push(this.slice({ start: position, end: span.start }), text)
      position = span.end
      index++
    }

    output.push(this.slice({ start: position, end: this.byteLength }))
    return output.join('')
  }
}
