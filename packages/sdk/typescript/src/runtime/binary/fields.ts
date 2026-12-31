import {
  payloadRecordReader,
  readPayloadArray
} from '@traq-flavored-markdown/core/spi'
import { object } from '@traq-flavored-markdown/core/validation'

import { maxLayoutDepth } from '../../generated/frame.js'
import { type Reader, type Writer, invalid } from './io.js'

export interface Field {
  read(r: Reader): unknown
  write(w: Writer, value: unknown): void
  sourceTextField?: string
  literal?: string
  tag?: { name: string; value: string }
}

const stringField: Field = {
  read: reader => reader.string(),
  write(writer, value) {
    if (typeof value !== 'string') return invalid()
    writer.string(value)
  }
}

export function compileNamedFields(entries: readonly unknown[], depth = 1) {
  const ids = new Map<string, number>()
  const fields = Array.from(entries, (entry, index) => {
    if (!Array.isArray(entry) || entry.length !== 2) return invalid()
    const [name, shape]: unknown[] = entry
    if (typeof name !== 'string' || !name || ids.has(name)) return invalid()

    ids.set(name, index)
    return { name, codec: compileField(shape, depth) }
  })

  return { ids, fields }
}

function compileField(shape: unknown, depth: number): Field {
  if (depth > maxLayoutDepth) return invalid()
  const nested = (value: unknown) => compileField(value, depth + 1)

  switch (shape) {
    case 'string':
      return stringField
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
        read: reader => reader.float(),
        write(writer, value) {
          if (typeof value !== 'number') return invalid()
          writer.float(value)
        }
      }
  }

  if (!object(shape)) return invalid()
  const keys = Object.keys(shape)
  if (keys.length !== 1) return invalid()

  const kind = keys[0]!
  const value = shape[kind]

  if (kind === 'literal' && typeof value === 'string') {
    const literal = value

    return {
      literal,
      read: () => literal,
      write: (_, v) => {
        if (v !== literal) invalid()
      }
    }
  }

  if (kind === 'variants' && Array.isArray(value)) {
    const values: unknown[] = [...value]
    if (!values.length) return invalid()

    const indices = new Map<string, number>()
    for (const [index, tag] of values.entries()) {
      if (typeof tag !== 'string' || indices.has(tag)) return invalid()
      indices.set(tag, index)
    }

    return {
      read: r => values[r.uint()] ?? invalid(),
      write(w, tag) {
        if (typeof tag !== 'string') return invalid()
        w.uint(indices.get(tag) ?? invalid())
      }
    }
  }

  if (kind === 'nullable') {
    const inner = nested(value)

    return {
      read: r => (r.boolean() ? inner.read(r) : null),
      write(w, v) {
        w.byte(Number(v !== null))
        if (v !== null) inner.write(w, v)
      }
    }
  }

  if (kind === 'array') {
    const inner = nested(value)

    return {
      read: r => readPayloadArray(r.arrayLength(), () => inner.read(r)),
      write(w, v) {
        if (!Array.isArray(v)) return invalid()
        w.payload.reserve(v.length)
        w.uint(v.length)
        for (const value of v) inner.write(w, value)
      }
    }
  }

  if (kind === 'object' && Array.isArray(value)) {
    const { fields } = compileNamedFields(value, depth + 1)
    const sourceTextField =
      fields.length === 1 && fields[0]!.codec === stringField
        ? fields[0]!.name
        : undefined
    const tags = fields.flatMap(({ name, codec }) =>
      codec.literal === undefined ? [] : [{ name, value: codec.literal }]
    )

    return {
      ...(sourceTextField && { sourceTextField }),
      ...(tags.length === 1 && { tag: tags[0]! }),
      read: payloadRecordReader<Reader>(
        fields.map(({ name, codec }) => ({ name, read: codec.read }))
      ),
      write(w, v) {
        if (!object(v) || Object.keys(v).length !== fields.length) {
          return invalid()
        }

        for (const { name, codec } of fields) {
          if (!Object.hasOwn(v, name)) return invalid()
          codec.write(w, v[name])
        }
      }
    }
  }

  if (kind === 'choice' && Array.isArray(value)) {
    const items = Array.from(value, nested)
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
