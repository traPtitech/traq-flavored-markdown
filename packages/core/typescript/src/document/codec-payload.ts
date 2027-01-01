import { utf8ByteLength } from '../boundary.js'

// Only containers constructed here can carry the cost of a complete JSON tree.
const sizes = new WeakMap<object, PayloadSize>()

export function payloadSize(value: unknown) {
  return typeof value === 'object' && value !== null
    ? sizes.get(value)
    : undefined
}

class PayloadSize {
  depth = 0
  values = 1
  bytes = 0

  include(value: unknown): boolean {
    const nested = payloadSize(value)
    if (nested) {
      this.depth = Math.max(this.depth, nested.depth + 1)
      this.values += nested.values
      this.bytes += nested.bytes
      return true
    }

    this.depth = Math.max(this.depth, 1)
    this.values++

    if (typeof value === 'string' && value.isWellFormed()) {
      this.bytes += utf8ByteLength(value)
      return true
    }

    return (
      value === null || typeof value === 'boolean' || Number.isFinite(value)
    )
  }
}

export function payloadRecordReader<Input>(
  fields: readonly { name: string; read(input: Input): unknown }[]
): (input: Input) => Readonly<Record<string, unknown>> {
  const members = Array.from(fields, ({ name, read }) => ({ name, read }))
  const names = new Set(members.map(field => field.name))

  if (
    names.size !== members.length ||
    members.some(({ name }) => typeof name !== 'string' || !name.isWellFormed())
  ) {
    throw new TypeError('Invalid payload field name')
  }

  if (members.length === 0) {
    const empty = Object.freeze({})
    sizes.set(empty, new PayloadSize())
    return () => empty
  }

  if (members.length === 1) {
    const { name, read } = members[0]!
    return input => {
      const value = read(input)
      const record = Object.freeze({ [name]: value })
      const size = new PayloadSize()
      size.values++
      if (size.include(value)) sizes.set(record, size)
      return record
    }
  }

  return input => {
    const size = new PayloadSize()
    size.values += members.length
    let owned = true

    const entries = members.map(({ name, read }) => {
      const value = read(input)
      owned &&= size.include(value)
      return [name, value] as const
    })

    const record = Object.freeze(Object.fromEntries(entries))
    if (owned) sizes.set(record, size)
    return record
  }
}

export function readPayloadArray<T>(
  count: number,
  read: () => T
): readonly T[] {
  if (!Number.isSafeInteger(count) || count < 0) {
    throw new RangeError('Invalid array length')
  }

  const size = new PayloadSize()
  size.bytes = count
  const items: T[] = []
  let owned = true

  for (let i = 0; i < count; i++) {
    const item = read()
    items.push(item)
    owned &&= size.include(item)
  }

  Object.freeze(items)
  if (owned) sizes.set(items, size)
  return items
}
