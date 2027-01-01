import { isRecord, parseJson } from '../../infrastructure/json.ts'

type PackedPackage = {
  name: string
  version: string
  filename: string
  integrity: string
  files: { path: string }[]
}

/** npm 11 returns an array; npm 12 keys pack results by package name. */
export function readNpmPack(output: string, name: string): PackedPackage {
  const invalidPackage = 'npm pack did not return a valid package for ' + name
  const parsed = parseJson(output, 'npm pack')
  const items: unknown[] = Array.isArray(parsed) ? parsed : []

  const packed = isRecord(parsed)
    ? parsed[name]
    : items.find(result => isRecord(result) && result.name === name)

  if (
    !isRecord(packed) ||
    packed.name !== name ||
    typeof packed.version !== 'string' ||
    !packed.version ||
    typeof packed.filename !== 'string' ||
    !packed.filename ||
    !Array.isArray(packed.files)
  ) {
    throw new Error(invalidPackage)
  }

  if (typeof packed.integrity !== 'string' || !packed.integrity.trim()) {
    throw new Error(invalidPackage + ': missing integrity')
  }

  const rows: unknown[] = packed.files
  const files = rows.map(file => {
    if (!isRecord(file) || typeof file.path !== 'string') {
      throw new Error(invalidPackage + ': a file path is missing')
    }

    return { path: file.path }
  })

  return {
    name,
    version: packed.version,
    filename: packed.filename,
    integrity: packed.integrity,
    files
  }
}
