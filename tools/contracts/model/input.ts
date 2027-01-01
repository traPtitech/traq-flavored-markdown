import { isRecord } from '../../infrastructure/json.ts'

export function invalid(path: string): never {
  throw new TypeError('Invalid contract manifest: ' + path)
}

export function record(value: unknown, path: string): Record<string, unknown> {
  if (!isRecord(value)) invalid(path)
  return value
}

export function checkKeys(
  input: Record<string, unknown>,
  path: string,
  allowed: string[]
) {
  for (const key of Object.keys(input)) {
    if (!allowed.includes(key)) invalid(path + '.' + key)
  }
}

export function string(value: unknown, path: string): string {
  if (typeof value !== 'string') invalid(path)
  return value
}

export function nonemptyString(value: unknown, path: string): string {
  return string(value, path) || invalid(path)
}

export function integer(value: unknown, path: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    invalid(path)
  }

  return value
}

export function positive(value: unknown, path: string): number {
  const result = integer(value, path)
  if (result === 0) invalid(path)
  return result
}

export function boolean(value: unknown, path: string): boolean {
  if (typeof value !== 'boolean') invalid(path)
  return value
}

export function strings(value: unknown, path: string): string[] {
  if (!Array.isArray(value)) invalid(path)
  return value.map((entry, index) => string(entry, `${path}[${index}]`))
}

export function entries<T>(
  value: unknown,
  path: string,
  parse: (value: unknown, path: string) => T
): Record<string, T> {
  return Object.fromEntries(
    Object.entries(record(value, path)).map(([key, entry]) => [
      key,
      parse(entry, `${path}.${key}`)
    ])
  )
}
