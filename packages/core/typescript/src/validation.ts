import { utf8ByteLength } from './boundary.js'
import { oneOf, uint } from './checks.js'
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
export {
  type Check,
  type Shape,
  arrayOf,
  nullable,
  oneOf,
  recordOf,
  taggedUnion,
  boolean,
  uint,
  string,
  object,
  fields
} from './checks.js'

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
