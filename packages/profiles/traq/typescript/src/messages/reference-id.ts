const hyphenated =
  /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/
const compact = /^[0-9a-fA-F]{32}$/

export function isHyphenatedId(id: string): boolean {
  return id.length === 36 && hyphenated.test(id)
}

export function referenceId(value: string): string | undefined {
  let id = value

  if (id.startsWith('{') && id.endsWith('}')) {
    id = id.slice(1, -1)
  } else if (id.startsWith('urn:uuid:')) {
    id = id.slice(9)
  }

  if (isHyphenatedId(id)) return id.replaceAll('-', '').toLowerCase()
  if (id.length === 32 && compact.test(id)) return id.toLowerCase()
}
