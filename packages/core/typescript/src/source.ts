import { utf8ByteLength } from './boundary.js'
import { DocumentValidationError, SourceEditError } from './errors.js'
import type { Span } from './tree.js'

export interface SourceEdit {
  span: Span
  text: string
}

const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })

// Only interior boundaries need entries. Zero marks a continuation byte or a low surrogate.
function indexOffsets(bytes: Uint8Array, units: number) {
  const Table = bytes.length <= 0x10000 ? Uint16Array : Uint32Array
  const utf8ToUtf16 = new Table(bytes.length)
  const utf16ToUtf8 = new Table(units)
  let unit = 0

  for (let byte = 0; byte < bytes.length; byte++) {
    const lead = bytes[byte]!
    if ((lead & 0xc0) === 0x80) continue

    utf8ToUtf16[byte] = unit
    utf16ToUtf8[unit] = byte
    unit += lead >= 0xf0 ? 2 : 1
  }

  return { utf8ToUtf16, utf16ToUtf8 }
}

/** Original text addressed by UTF-8 bytes. Decoding always preserves BOM characters. */
export class SourceText {
  readonly text: string
  readonly byteLength: number
  #bytes?: Uint8Array
  #offsetCache?: ReturnType<typeof indexOffsets>

  constructor(text: string) {
    if (typeof text !== 'string') throw new TypeError('Expected source string')

    this.text = text
    this.byteLength = utf8ByteLength(text)
    Object.freeze(this)
  }

  get #ascii() {
    return this.byteLength === this.text.length
  }

  #encoded() {
    return (this.#bytes ??= encoder.encode(this.text))
  }

  isBoundary(offset: number): boolean {
    if (
      !Number.isSafeInteger(offset) ||
      offset < 0 ||
      offset > this.byteLength
    ) {
      return false
    }

    if (offset === 0 || offset === this.byteLength || this.#ascii) return true

    return (this.#encoded()[offset]! & 0xc0) !== 0x80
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
    if (!this.#validSpan(span)) {
      throw new DocumentValidationError('Invalid source UTF-8 span', {
        path: '$.span',
        span
      })
    }
  }

  slice(span: Span): string {
    this.assertSpan(span)

    if (this.#ascii) {
      return this.text.slice(span.start, span.end)
    }

    return decoder.decode(this.#encoded().subarray(span.start, span.end))
  }

  /** A copy for transport; callers cannot mutate this source's backing bytes. */
  bytes(): Uint8Array {
    return this.#bytes?.slice() ?? encoder.encode(this.text)
  }

  /** Convert an original UTF-8 byte boundary to a JavaScript string offset. */
  utf16Offset(byteOffset: number): number {
    return this.#convert(byteOffset, 'utf8ToUtf16')
  }

  /** Convert a JavaScript offset, rejecting positions inside surrogate pairs. */
  byteOffset(utf16Offset: number): number {
    return this.#convert(utf16Offset, 'utf16ToUtf8')
  }

  #convert(offset: number, direction: 'utf8ToUtf16' | 'utf16ToUtf8') {
    const fromBytes = direction === 'utf8ToUtf16'
    const length = fromBytes ? this.byteLength : this.text.length

    if (!Number.isSafeInteger(offset) || offset < 0 || offset > length) {
      throw new TypeError(
        fromBytes
          ? 'Invalid source UTF-8 offset'
          : 'Invalid source UTF-16 offset'
      )
    }

    if (offset === 0) return 0
    if (offset === length) return fromBytes ? this.text.length : this.byteLength
    if (this.#ascii) return offset

    this.#offsetCache ??= indexOffsets(this.#encoded(), this.text.length)
    const result = this.#offsetCache[direction][offset]
    if (!result) {
      throw new TypeError(
        fromBytes
          ? 'Invalid source UTF-8 offset'
          : 'Invalid source UTF-16 boundary'
      )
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
