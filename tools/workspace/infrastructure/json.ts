import { readFile } from 'node:fs/promises'

export function parseJson(source: string, location: string): unknown {
  try {
    return JSON.parse(source)
  } catch (cause) {
    throw new Error(`Invalid JSON in ${location}`, { cause })
  }
}

export async function readJson(file: string): Promise<unknown> {
  return parseJson(await readFile(file, 'utf8'), file)
}

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

export function jsonObject(
  value: unknown,
  location: string
): Record<string, unknown> {
  if (!isRecord(value)) throw new Error(`Expected an object in ${location}`)
  return value
}

export function jsonString(value: unknown, location: string): string {
  if (typeof value !== 'string') {
    throw new Error(`Expected a string in ${location}`)
  }

  return value
}

export function jsonArray(value: unknown, location: string): unknown[] {
  if (!Array.isArray(value)) throw new Error(`Expected an array in ${location}`)
  return value
}

export function stringRecord(
  value: unknown,
  location: string
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(jsonObject(value, location)).map(([key, item]) => [
      key,
      jsonString(item, `${location}.${key}`)
    ])
  )
}

export function optionalField<T>(
  value: unknown,
  location: string,
  parse: (value: unknown, location: string) => T
): T | undefined {
  return value === undefined ? undefined : parse(value, location)
}
