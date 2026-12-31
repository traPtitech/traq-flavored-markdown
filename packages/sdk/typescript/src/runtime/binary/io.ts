import { type SourceText, documentLimits } from '@traq-flavored-markdown/core'
import {
  ByteBudget,
  utf8ByteLength
} from '@traq-flavored-markdown/core/validation'

import { MarkdownError } from '../errors.js'

export function invalid(): never {
  throw new TypeError('Invalid TFMB document')
}

export const decoder = new TextDecoder('utf-8', {
  fatal: true,
  ignoreBOM: true
})
const encoder = new TextEncoder()

function writeUtf8(value: string, destination: Uint8Array<ArrayBuffer>) {
  const { read, written } = encoder.encodeInto(value, destination)
  if (read !== value.length || written !== destination.length) invalid()
}

export class Reader {
  private offset = 0
  private end: number
  private view?: DataView

  constructor(
    private readonly bytes: Uint8Array,
    private readonly budget = new ByteBudget(
      documentLimits.payloadBytes,
      invalid
    )
  ) {
    this.end = bytes.length
  }

  limitTo(end: number) {
    if (end < this.offset || end > this.bytes.length) return invalid()
    this.end = end
  }

  private advance(length: number) {
    const start = this.offset
    if (length > this.end - start) return invalid()
    this.offset += length
    return start
  }

  byte() {
    return this.bytes[this.advance(1)]!
  }

  boolean() {
    const b = this.byte()
    if (b > 1) return invalid()
    return b === 1
  }

  uint() {
    let value = 0

    for (let shift = 0; shift <= 28; shift += 7) {
      const b = this.byte()
      if ((shift === 28 && b > 15) || (shift > 0 && b === 0)) return invalid()
      value |= (b & 127) << shift
      if (b < 128) return value >>> 0
    }

    return invalid()
  }

  float() {
    const start = this.advance(8)
    const { buffer, byteOffset, byteLength } = this.bytes
    this.view ??= new DataView(buffer, byteOffset, byteLength)
    const value = this.view.getFloat64(start, true)

    return Number.isFinite(value) ? value : invalid()
  }

  arrayLength() {
    const count = this.uint()
    this.budget.reserve(count)
    return count
  }

  array<T>(item: () => T) {
    const count = this.arrayLength()
    const items: T[] = []

    for (let i = 0; i < count; i++) items.push(item())

    return items
  }

  string() {
    const length = this.uint()
    this.budget.reserve(length)
    const start = this.advance(length)
    return decoder.decode(this.bytes.subarray(start, this.offset))
  }

  finish() {
    if (this.offset !== this.end) invalid()
  }
}

export class Writer {
  bytes: Uint8Array<ArrayBuffer>
  view: DataView<ArrayBuffer>

  constructor(
    public offset: number,
    readonly limit: number,
    readonly payload: ByteBudget
  ) {
    this.checkCapacity(offset)
    this.bytes = new Uint8Array(Math.min(limit, offset + 256))
    this.view = new DataView(this.bytes.buffer)
  }

  private checkCapacity(required: number) {
    if (required > this.limit) {
      throw new MarkdownError({
        code: 'resource_limit',
        resource: 'input_bytes',
        limit: this.limit,
        message: 'input_bytes limit exceeded'
      })
    }
  }

  reserve(n: number) {
    const start = this.offset
    const end = start + n
    this.checkCapacity(end)

    if (end > this.bytes.length) {
      const next = new Uint8Array(
        Math.min(this.limit, Math.max(this.bytes.length * 2, end))
      )

      next.set(this.bytes)
      this.bytes = next
      this.view = new DataView(next.buffer)
    }

    this.offset = end
    return start
  }

  byte(b: number) {
    const at = this.reserve(1)
    this.bytes[at] = b
  }

  uint(n: number) {
    if (n >>> 0 !== n) invalid()

    while (n >= 128) {
      this.byte(n | 128)
      n >>>= 7
    }

    this.byte(n)
  }

  float(value: number) {
    if (!Number.isFinite(value)) invalid()
    const at = this.reserve(8)
    this.view.setFloat64(at, value, true)
  }

  string(value: string) {
    const length = utf8ByteLength(value)
    this.payload.reserve(length)
    this.uint(length)
    const start = this.reserve(length)
    writeUtf8(value, this.bytes.subarray(start, this.offset))
  }

  // The request cache retains the frame, so keep exactly its encoded length.
  finishWithSource(source: SourceText): Uint8Array<ArrayBuffer> {
    const length = this.offset + source.byteLength
    this.checkCapacity(length)

    const frame =
      length === this.bytes.length ? this.bytes : new Uint8Array(length)
    if (frame !== this.bytes) frame.set(this.bytes.subarray(0, this.offset))

    writeUtf8(source.text, frame.subarray(this.offset))
    return frame
  }
}
