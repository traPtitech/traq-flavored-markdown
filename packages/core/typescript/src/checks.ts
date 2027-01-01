import { utf8ByteLength } from './boundary.js'

export type Check = (value: unknown) => boolean
type Checked<C> = C extends (value: unknown) => value is infer T ? T : unknown
export type Shape<S> = { [K in keyof S]: Checked<S[K]> }

// Only built-in combinators describe fixed values. Arbitrary predicates run
// after the input has been bounded and detached.
export interface FixedStrings {
  readonly values?: ReadonlyMap<string, number>
  readonly items?: FixedStrings
  readonly fields?: ReadonlyMap<string, FixedStrings>
  readonly discriminator?: string
  readonly variants?: ReadonlyMap<string, FixedStrings>
}

const rules = new WeakMap<Check, FixedStrings>()

export function fixedStrings(check: Check) {
  return rules.get(check)
}

function withFixedStrings<C extends Check>(
  check: C,
  rule: FixedStrings | undefined
): C {
  if (rule) rules.set(check, rule)
  return check
}

function fixedValues(values: readonly unknown[]) {
  const sizes = new Map<string, number>()

  for (const value of values) {
    if (typeof value === 'string' && value.isWellFormed()) {
      sizes.set(value, utf8ByteLength(value))
    }
  }

  return sizes.size ? { values: sizes } : undefined
}

function fixedChildren(entries: Iterable<readonly [string, Check]>) {
  const children = new Map<string, FixedStrings>()

  for (const [name, check] of entries) {
    const child = fixedStrings(check)
    if (child) children.set(name, child)
  }

  return children.size ? children : undefined
}

// Called only on owned snapshots. Visit just the branches containing fixed strings.
export function fixedByteLength(value: unknown, rule: FixedStrings): number {
  if (typeof value === 'string') return rule.values?.get(value) ?? 0
  if (!value || typeof value !== 'object') return 0

  let bytes = 0

  if (Array.isArray(value)) {
    if (rule.items) {
      for (const item of value) bytes += fixedByteLength(item, rule.items)
    }

    return bytes
  }

  const record = value as Record<string, unknown>
  if (rule.discriminator !== undefined) {
    if (!Object.hasOwn(record, rule.discriminator)) return 0
    const tag = record[rule.discriminator]
    const variant = typeof tag === 'string' && rule.variants?.get(tag)
    return variant ? fixedByteLength(record, variant) : 0
  }

  if (rule.fields) {
    for (const [key, child] of rule.fields) {
      if (Object.hasOwn(record, key)) {
        bytes += fixedByteLength(record[key], child)
      }
    }
  }

  return bytes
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
  const validate = (value: unknown): value is Checked<C>[] => {
    if (!Array.isArray(value) || value.length < min || value.length > max) {
      return false
    }

    for (let index = 0; index < value.length; index++) {
      if (!checkOwn(value, index, check)) return false
    }

    return true
  }

  const items = fixedStrings(check)
  return withFixedStrings(validate, items && { items })
}

export const uint = (value: unknown): value is number =>
  typeof value === 'number' &&
  Number.isInteger(value) &&
  value >= 0 &&
  value <= 0xffffffff

export function nullable<C extends Check>(check: C) {
  return withFixedStrings(
    (value: unknown): value is Checked<C> | null =>
      value === null || check(value),
    fixedStrings(check)
  )
}

export function oneOf<const T>(...values: T[]) {
  return withFixedStrings(
    (value: unknown): value is T =>
      values.some(candidate => candidate === value),
    fixedValues(values)
  )
}

export const object = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

function validatorEntries(fields: Record<string, Check>, names: Set<string>) {
  if (!plainObject(fields)) {
    throw new TypeError('Expected a plain record of node data validators')
  }

  const entries: [string, Check][] = []
  for (const name of Reflect.ownKeys(fields)) {
    const field = Object.getOwnPropertyDescriptor(fields, name)
    if (
      typeof name !== 'string' ||
      !name ||
      !field?.enumerable ||
      !('value' in field) ||
      typeof field.value !== 'function'
    ) {
      throw new TypeError('Expected a validator for each named field')
    }

    if (names.has(name)) throw new TypeError('Duplicate field: ' + name)
    names.add(name)
    entries.push([name, field.value])
  }

  return entries
}

/** Compile the field list once for contracts reused across many nodes. */
export function recordOf(
  required: Record<string, Check>,
  optional: Record<string, Check> = {}
): Check {
  const names = new Set<string>()
  const requiredEntries = validatorEntries(required, names)
  const optionalEntries = validatorEntries(optional, names)

  const validate: Check = value => {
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

  const fields = fixedChildren([...requiredEntries, ...optionalEntries])
  return withFixedStrings(validate, fields && { fields })
}

export function taggedUnion(
  discriminator: string,
  variants: readonly (readonly [string, Check])[]
): Check {
  const checks = new Map(variants)
  if (typeof discriminator !== 'string' || !discriminator || !checks.size) {
    throw new TypeError(
      'Expected a discriminator and at least one union variant'
    )
  }

  if (checks.size !== variants.length) {
    throw new TypeError('Duplicate union tag')
  }

  for (const [tag, check] of checks) {
    if (typeof tag !== 'string' || !tag || typeof check !== 'function') {
      throw new TypeError('Invalid union variant')
    }
  }

  const validate: Check = value => {
    if (!plainObject(value)) return false

    const field = Object.getOwnPropertyDescriptor(value, discriminator)
    if (!field || !('value' in field) || typeof field.value !== 'string') {
      return false
    }

    return checks.get(field.value)?.(value) ?? false
  }

  const children = fixedChildren(checks)
  return withFixedStrings(
    validate,
    children && { discriminator, variants: children }
  )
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
