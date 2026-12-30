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
  offset = 0
  constructor(
    readonly bytes: Uint8Array,
    private readonly budget = new ByteBudget(
      documentLimits.payloadBytes,
      invalid
    )
  ) {}

  take(n: number) {
    const start = this.offset
    if (n < 0 || n > this.bytes.length - start) return invalid()
    this.offset += n
    return this.bytes.subarray(start, start + n)
  }

  byte() {
    return this.bytes[this.offset++] ?? invalid()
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
    const data = this.take(8)
    const value = new DataView(data.buffer, data.byteOffset, 8).getFloat64(
      0,
      true
    )

    return Number.isFinite(value) ? value : invalid()
  }

  array<T>(item: () => T) {
    const count = this.uint()
    this.budget.reserve(count)
    const items: T[] = []

    for (let i = 0; i < count; i++) items.push(item())

    return items
  }

  string() {
    const length = this.uint()
    this.budget.reserve(length)
    return decoder.decode(this.take(length))
  }

  finish() {
    if (this.offset !== this.bytes.length) invalid()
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
