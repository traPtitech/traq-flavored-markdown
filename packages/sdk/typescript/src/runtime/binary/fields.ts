import { documentLimits } from '@traq-flavored-markdown/core'
import { ByteBudget, object } from '@traq-flavored-markdown/core/validation'

import { maxLayoutDepth, maxLayoutKinds } from '../../generated/frame.js'

export function invalid(): never {
  throw new TypeError('Invalid TFMB document')
}

export const decoder = new TextDecoder('utf-8', {
  fatal: true,
  ignoreBOM: true
})
const encoder = new TextEncoder()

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
  bytes: Uint8Array
  constructor(
    public offset: number,
    readonly limit: number,
    readonly payload: ByteBudget
  ) {
    if (offset > limit) throw new RangeError('input_bytes')
    this.bytes = new Uint8Array(Math.min(limit, offset + 256))
  }

  reserve(n: number) {
    const start = this.offset
    const end = start + n
    if (end > this.limit) throw new RangeError('input_bytes')

    if (end > this.bytes.length) {
      const next = new Uint8Array(
        Math.min(this.limit, Math.max(this.bytes.length * 2, end))
      )

      next.set(this.bytes)
      this.bytes = next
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

  append(data: Uint8Array) {
    const at = this.reserve(data.length)
    this.bytes.set(data, at)
  }

  string(value: string) {
    const data = encoder.encode(value)
    this.payload.reserve(data.length)
    this.uint(data.length)
    this.append(data)
  }
}

interface Field {
  read(r: Reader): unknown
  write(w: Writer, value: unknown): void
  literal?: string
  tag?: { name: string; value: string }
}

function field(shape: unknown, depth = 1): Field {
  if (depth > maxLayoutDepth) return invalid()
  const nested = (value: unknown) => field(value, depth + 1)

  switch (shape) {
    case 'string':
      return {
        read: r => r.string(),
        write(w, v) {
          if (typeof v !== 'string') return invalid()
          w.string(v)
        }
      }
    case 'boolean':
      return {
        read: r => r.boolean(),
        write(w, v) {
          if (typeof v !== 'boolean') return invalid()
          w.byte(Number(v))
        }
      }
    case 'uint':
      return {
        read: r => r.uint(),
        write(w, v) {
          if (typeof v !== 'number') return invalid()
          w.uint(v)
        }
      }
    case 'float':
      return {
        read(r) {
          const data = r.take(8)
          const v = new DataView(data.buffer, data.byteOffset, 8).getFloat64(
            0,
            true
          )

          return Number.isFinite(v) ? v : invalid()
        },
        write(w, v) {
          if (typeof v !== 'number' || !Number.isFinite(v)) return invalid()
          const at = w.reserve(8)
          new DataView(w.bytes.buffer).setFloat64(at, v, true)
        }
      }
  }

  if (!object(shape) || Object.keys(shape).length !== 1) return invalid()

  if (typeof shape.literal === 'string') {
    const literal = shape.literal

    return {
      literal,
      read: () => literal,
      write: (_, v) => {
        if (v !== literal) invalid()
      }
    }
  }

  if (Array.isArray(shape.variants)) {
    const values: unknown[] = [...shape.variants]
    if (
      !values.length ||
      !values.every(value => typeof value === 'string') ||
      new Set(values).size !== values.length
    ) {
      return invalid()
    }

    return {
      read: r => values[r.uint()] ?? invalid(),
      write: (w, v) =>
        w.uint(values.indexOf(typeof v === 'string' ? v : invalid()))
    }
  }

  if ('nullable' in shape) {
    const inner = nested(shape.nullable)

    return {
      read: r => (r.boolean() ? inner.read(r) : null),
      write(w, v) {
        w.byte(Number(v !== null))
        if (v !== null) inner.write(w, v)
      }
    }
  }

  if ('array' in shape) {
    const inner = nested(shape.array)

    return {
      read: r => r.array(() => inner.read(r)),
      write(w, v) {
        if (!Array.isArray(v)) return invalid()
        w.payload.reserve(v.length)
        w.uint(v.length)
        for (const value of v) inner.write(w, value)
      }
    }
  }

  if (Array.isArray(shape.object)) {
    const names = new Set<string>()
    const fields = shape.object.map((entry: unknown) => {
      if (
        !Array.isArray(entry) ||
        entry.length !== 2 ||
        typeof entry[0] !== 'string' ||
        !entry[0] ||
        names.has(entry[0])
      ) {
        return invalid()
      }

      names.add(entry[0])
      return [entry[0], nested(entry[1])] as const
    })
    const tags = fields.flatMap(([name, item]) =>
      item.literal === undefined ? [] : [{ name, value: item.literal }]
    )

    return {
      ...(tags.length === 1 && { tag: tags[0]! }),
      read: r =>
        Object.fromEntries(fields.map(([name, item]) => [name, item.read(r)])),
      write(w, v) {
        if (!object(v) || Object.keys(v).length !== fields.length) {
          return invalid()
        }

        for (const [name, item] of fields) {
          if (!Object.hasOwn(v, name)) return invalid()
          item.write(w, v[name])
        }
      }
    }
  }

  if (Array.isArray(shape.choice)) {
    const items = shape.choice.map(nested)
    const discriminator = items[0]?.tag?.name
    if (!discriminator) return invalid()

    const indices = new Map<string, number>()

    for (const [index, { tag }] of items.entries()) {
      if (!tag?.value || tag.name !== discriminator || indices.has(tag.value)) {
        return invalid()
      }

      indices.set(tag.value, index)
    }

    return {
      read: r => (items[r.uint()] ?? invalid()).read(r),
      write(w, v) {
        if (!object(v) || !Object.hasOwn(v, discriminator)) return invalid()
        const tag = v[discriminator]
        if (typeof tag !== 'string') return invalid()

        const index = indices.get(tag) ?? invalid()
        w.uint(index)
        items[index]!.write(w, v)
      }
    }
  }

  return invalid()
}

export function compileLayout(layout: unknown, sourceText?: unknown) {
  if (!Array.isArray(layout) || layout.length > maxLayoutKinds) return invalid()
  const ids = new Map<string, number>()
  const kinds = layout.map((pair: unknown, index) => {
    if (
      !Array.isArray(pair) ||
      pair.length !== 2 ||
      typeof pair[0] !== 'string' ||
      !pair[0] ||
      ids.has(pair[0])
    ) {
      return invalid()
    }

    ids.set(pair[0], index)
    return { kind: pair[0], codec: field(pair[1]) }
  })

  if (sourceText === undefined) return { ids, kinds }

  if (
    !object(sourceText) ||
    typeof sourceText.kind !== 'string' ||
    !sourceText.kind ||
    typeof sourceText.field !== 'string' ||
    !sourceText.field
  ) {
    return invalid()
  }

  const { kind, field: name } = sourceText
  const id = ids.get(kind)
  if (id === undefined) return invalid()

  const shape: unknown = layout[id][1]
  if (
    !object(shape) ||
    !Array.isArray(shape.object) ||
    shape.object.length !== 1
  ) {
    return invalid()
  }

  const entry: unknown = shape.object[0]
  if (!Array.isArray(entry) || entry[0] !== name || entry[1] !== 'string') {
    return invalid()
  }

  return { ids, kinds, sourceText: { kind, field: name } }
}

export type Layout = ReturnType<typeof compileLayout>
