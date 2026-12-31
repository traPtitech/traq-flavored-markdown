import {
  ByteBudget,
  dataField,
  jsonStringByteLength,
  utf8ByteLength
} from './boundary.js'
import { type FixedStrings, fixedByteLength } from './checks.js'
import { payloadSize } from './document/codec-payload.js'

export type JsonFailure = 'data' | 'unicode' | 'bytes' | 'depth' | 'values'

/** Shared diagnostic for safe snapshots and transport serialization. */
export class JsonBoundaryError extends TypeError {
  constructor(
    message: string,
    readonly reason: JsonFailure,
    readonly path: string
  ) {
    super(message)
    this.name = 'JsonBoundaryError'
  }
}

export interface JsonLimits {
  bytes: number
  depth: number
  values?: number | undefined
}

/** Deeply frozen payload snapshots share a cumulative allocation and work budget. */
export class JsonSnapshot {
  readonly #traversal: JsonTraversal

  constructor(limits: JsonLimits) {
    this.#traversal = new JsonTraversal(limits, 'payload')
  }

  get byteLength(): number {
    return this.#traversal.byteLength
  }

  string(value: string, path = '$'): string {
    return this.#traversal.string(value, path)
  }

  snapshot(value: unknown, path = '$'): unknown {
    return this.#traversal.read(value, path)
  }
}

/** Each encoding owns its budget and omits object fields whose value is undefined. */
export function encodeJson(
  value: unknown,
  limits: JsonLimits,
  path = '$'
): string {
  const traversal = new JsonTraversal(limits, 'wire')
  traversal.read(value, path)
  return traversal.encoded()
}

/** Both representations share data, Unicode, cycle, depth and work checks. */
export class JsonTraversal {
  readonly #budget: ByteBudget
  readonly #active = new Set<object>()
  readonly #limits: JsonLimits
  readonly #maxValues: number
  readonly #chunks: string[] = []
  #values = 0
  #fixedBytes = 0
  #path = '$'

  get fixedBytes() {
    return this.#fixedBytes
  }

  get byteLength(): number {
    return this.#limits.bytes - this.#budget.remaining
  }

  constructor(
    options: JsonLimits,
    readonly representation: 'payload' | 'wire'
  ) {
    for (const value of [
      options.bytes,
      options.depth,
      options.values ?? options.bytes + 1
    ]) {
      if (!Number.isSafeInteger(value) || value < 0) {
        throw new JsonBoundaryError(
          'JSON limits must be nonnegative safe integers',
          'data',
          '$'
        )
      }
    }

    this.#limits = { ...options }
    this.#maxValues = options.values ?? options.bytes + 1

    this.#budget = new ByteBudget(
      options.bytes,
      () =>
        new JsonBoundaryError('JSON byte limit exceeded', 'bytes', this.#path)
    )
  }

  /** Charge a node kind or another string belonging to the same payload budget. */
  string(value: string, path = '$'): string {
    this.#path = path

    if (value.length > this.#budget.remaining) {
      this.#budget.reserve(value.length)
    }

    let length: number

    try {
      length =
        this.representation === 'wire'
          ? jsonStringByteLength(value)
          : utf8ByteLength(value)
    } catch {
      throw new JsonBoundaryError(
        'Text contains an unpaired surrogate',
        'unicode',
        path
      )
    }

    this.#budget.reserve(length)
    return value
  }

  read(value: unknown, path = '$', rule?: FixedStrings): unknown {
    const size =
      this.representation === 'payload' ? payloadSize(value) : undefined

    // A failed aggregate check falls through to locate the precise offending field.
    if (
      size &&
      size.depth <= this.#limits.depth &&
      this.#values + size.values <= this.#maxValues
    ) {
      const fixed = rule ? fixedByteLength(value, rule) : 0
      const bytes = size.bytes - fixed
      if (bytes <= this.#budget.remaining) {
        this.#budget.reserve(bytes)
        this.#fixedBytes += fixed
        this.#values += size.values
        return value
      }
    }

    return this.#visit(value, path, 0, rule)
  }

  encoded(): string {
    return this.#chunks.join('')
  }

  #fail(message: string, reason: JsonFailure, path: string): never {
    throw new JsonBoundaryError(message, reason, path)
  }

  #work(path: string): void {
    if (++this.#values > this.#maxValues) {
      this.#fail('JSON value limit exceeded', 'values', path)
    }
  }

  #field(value: object, key: string, path: string): unknown {
    try {
      if (!Object.hasOwn(value, key)) {
        this.#fail('JSON fields must be own data properties', 'data', path)
      }

      return dataField(value, key)
    } catch (cause) {
      if (cause instanceof JsonBoundaryError) throw cause

      this.#fail('JSON accessors are not supported', 'data', path)
    }
  }

  #token(text: string): void {
    this.#budget.reserve(text.length)
    this.#chunks.push(text)
  }

  #visit(
    value: unknown,
    path: string,
    depth: number,
    rule?: FixedStrings
  ): unknown {
    this.#path = path
    this.#work(path)
    const wire = this.representation === 'wire'

    if (!wire) {
      if (depth > this.#limits.depth) {
        this.#fail('JSON nesting limit exceeded', 'depth', path)
      }
    }

    if (typeof value === 'string') {
      const fixed = rule?.values?.get(value)
      if (fixed !== undefined) {
        this.#fixedBytes += fixed
        return value
      }

      this.string(value, path)
      if (wire) this.#chunks.push(JSON.stringify(value))

      return value
    }

    if (
      value === null ||
      typeof value === 'boolean' ||
      (typeof value === 'number' && Number.isFinite(value))
    ) {
      if (wire) this.#token(JSON.stringify(value))

      return value
    }

    if (typeof value !== 'object') {
      this.#fail('Expected a finite JSON data value', 'data', path)
    }

    if (wire && depth >= this.#limits.depth) {
      this.#fail('JSON nesting limit exceeded', 'depth', path)
    }

    if (this.#active.has(value)) {
      this.#fail('JSON data contains a cycle', 'data', path)
    }

    const array = Array.isArray(value)
    const prototype: unknown = Object.getPrototypeOf(value)

    if (
      array
        ? prototype !== Array.prototype
        : prototype !== Object.prototype && prototype !== null
    ) {
      this.#fail('Expected a plain JSON object or array', 'data', path)
    }

    this.#active.add(value)

    try {
      if (array) {
        const length = value.length

        // Reject sparse or enormous arrays before inspecting or allocating their elements.
        if (wire) {
          if (length > Math.floor(this.#budget.remaining / 2)) {
            this.#budget.reserve(this.#budget.remaining + 1)
          }

          this.#token('[')
        } else {
          this.#budget.reserve(length)
        }

        const copy: unknown[] = []

        for (let index = 0; index < length; index++) {
          if (wire && index) this.#token(',')

          const itemPath = `${path}[${index}]`

          const item = this.#visit(
            this.#field(value, String(index), itemPath),
            itemPath,
            depth + 1,
            rule?.items
          )

          if (!wire) copy.push(item)
        }

        if (wire) this.#token(']')

        return wire ? undefined : Object.freeze(copy)
      }

      if (wire) this.#token('{')

      // Use the same descriptor value for dispatch and copying, even for a proxy.
      const discriminator = rule?.discriminator
      const tag =
        discriminator !== undefined && Object.hasOwn(value, discriminator)
          ? this.#field(
              value,
              discriminator,
              path + '[' + JSON.stringify(discriminator) + ']'
            )
          : undefined
      const fields =
        typeof tag === 'string'
          ? rule?.variants?.get(tag)?.fields
          : rule?.fields
      const copy: Record<string, unknown> = {}
      let first = true

      for (const key in value) {
        if (!Object.hasOwn(value, key)) continue

        const label = key.length > 80 ? key.slice(0, 80) + '…' : key
        const fieldPath = `${path}[${JSON.stringify(label)}]`
        this.#work(fieldPath)
        const field =
          key === discriminator ? tag : this.#field(value, key, fieldPath)
        if (wire && field === undefined) continue
        if (wire && !first) this.#token(',')

        first = false
        if (!wire && !key.isWellFormed()) {
          this.#fail(
            'Text contains an unpaired surrogate',
            'unicode',
            fieldPath
          )
        }

        if (wire) {
          this.string(key, fieldPath)
          this.#chunks.push(JSON.stringify(key))
          this.#token(':')
        }

        const item = this.#visit(field, fieldPath, depth + 1, fields?.get(key))

        if (!wire) {
          Object.defineProperty(copy, key, { value: item, enumerable: true })
        }
      }

      if (wire) this.#token('}')

      return wire ? undefined : Object.freeze(copy)
    } finally {
      this.#active.delete(value)
    }
  }
}
