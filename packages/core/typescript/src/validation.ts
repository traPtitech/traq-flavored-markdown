import { utf8ByteLength } from './boundary.js'
import type { SyntaxMarker } from './syntax.js'

// Small validators shared by the common AST and plugin-owned payload codecs.
export {
  dataField,
  utf8ByteLength,
  jsonStringByteLength,
  ByteBudget
} from './boundary.js'
export { JsonSnapshot, encodeJson, JsonBoundaryError } from './bounded-json.js'
export type { JsonLimits, JsonFailure } from './bounded-json.js'
export type Check = (value: unknown) => boolean
type Checked<C> = C extends (value: unknown) => value is infer T ? T : unknown
export type Shape<S> = { [K in keyof S]: Checked<S[K]> }

export type Synchronous<T> = T &
  ([Extract<T, { then: (...args: never[]) => unknown }>] extends [never]
    ? unknown
    : never)

export function assertSynchronous<T>(
  value: T,
  message = 'Output transforms must be synchronous'
): asserts value is Synchronous<T> {
  if (
    value !== null &&
    (typeof value === 'object' || typeof value === 'function') &&
    'then' in value &&
    typeof value.then === 'function'
  ) {
    // Observe native rejections across realms without invoking custom thenables.
    try {
      void Promise.prototype.then.call(value, undefined, () => undefined)
    } catch {
      // A plain thenable lacks the internal Promise slots.
    }

    throw new TypeError(message)
  }
}

export const string = (value: unknown): value is string =>
  typeof value === 'string'

export const boolean = (value: unknown): value is boolean =>
  typeof value === 'boolean'

function checkOwn(value: object, key: PropertyKey, check: Check): boolean {
  const field = Object.getOwnPropertyDescriptor(value, key)
  return field !== undefined && 'value' in field && check(field.value)
}

export function arrayOf<C extends Check>(check: C, min = 0, max = Infinity) {
  return (value: unknown): value is Checked<C>[] => {
    if (!Array.isArray(value) || value.length < min || value.length > max) {
      return false
    }

    for (let index = 0; index < value.length; index++) {
      if (!checkOwn(value, index, check)) return false
    }

    return true
  }
}

export const uint = (value: unknown): value is number =>
  typeof value === 'number' &&
  Number.isInteger(value) &&
  value >= 0 &&
  value <= 0xffffffff

export const nullable =
  <C extends Check>(check: C) =>
  (value: unknown): value is Checked<C> | null =>
    value === null || check(value)

export const oneOf =
  <const T>(...values: T[]) =>
  (value: unknown): value is T =>
    values.some(candidate => candidate === value)

export const object = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

/** Compile the field list once for contracts reused across many nodes. */
export function recordOf(
  required: Record<string, Check>,
  optional: Record<string, Check> = {}
): Check {
  const requiredEntries = Object.entries(required)
  const optionalEntries = Object.entries(optional)
  const names = new Set([...Object.keys(required), ...Object.keys(optional)])

  return value => {
    if (!plainObject(value)) return false

    for (const [key, check] of requiredEntries) {
      if (!checkOwn(value, key, check)) return false
    }

    for (const [key, check] of optionalEntries) {
      if (Object.hasOwn(value, key) && !checkOwn(value, key, check)) {
        return false
      }
    }

    return Object.keys(value).every(key => names.has(key))
  }
}

export function taggedUnion(
  discriminator: string,
  variants: readonly (readonly [string, Check])[]
): Check {
  const checks = new Map(variants)
  if (checks.size !== variants.length) {
    throw new TypeError('Duplicate union tag')
  }

  return value => {
    if (!plainObject(value)) return false

    const field = Object.getOwnPropertyDescriptor(value, discriminator)
    if (!field || !('value' in field) || typeof field.value !== 'string') {
      return false
    }

    return checks.get(field.value)?.(value) ?? false
  }
}

function plainObject(value: unknown): value is Record<string, unknown> {
  if (!object(value)) return false

  const prototype: unknown = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

export function fields<
  R extends Record<string, Check>,
  O extends Record<string, Check> = Record<never, Check>
>(
  value: unknown,
  required: R,
  optional: O = {} as O
): value is Shape<R> & Partial<Shape<O>> {
  return recordOf(required, optional)(value)
}

export function assertSyntaxMarker(marker: SyntaxMarker, sourceBytes: number) {
  if (marker.kind === 'prefix') {
    if (
      !uint(marker.columns) ||
      marker.columns > sourceBytes * 4 + 4 ||
      utf8ByteLength(marker.text) > sourceBytes * 4
    ) {
      throw new TypeError('Invalid prefix marker')
    }
  } else if (
    !plainMarkerKind(marker.kind) ||
    Object.hasOwn(marker, 'columns') ||
    Object.hasOwn(marker, 'text')
  ) {
    throw new TypeError('Invalid syntax marker')
  }
}

const plainMarkerKind = oneOf(
  'open',
  'close',
  'info',
  'separator',
  'definition'
)
