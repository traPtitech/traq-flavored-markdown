import { entries, invalid, record, string, strings } from './input.ts'

const identifier = /^[a-z][a-z0-9]*(?:_[a-z][a-z0-9]*)*$/

function parseDelimiters(value: unknown, path: string) {
  if (!Array.isArray(value) || !value.length) invalid(path)

  const markers = new Set<string>()
  const variants = new Set<string>()

  return value.map((choice, index) => {
    const at = `${path}[${index}]`
    const entry = record(choice, at)
    const variant = string(entry.variant, at + '.variant')
    const marker = string(entry.marker, at + '.marker')

    if (!identifier.test(variant) || variants.has(variant)) {
      invalid(at + '.variant')
    }

    if (!marker || markers.has(marker)) invalid(at + '.marker')

    markers.add(marker)
    variants.add(variant)
    return { marker, variant }
  })
}

export function parseSyntax(value: unknown, group: string) {
  const syntax = record(value, '$.syntax')
  if (syntax.group !== group || !identifier.test(group)) {
    invalid('$.syntax.group')
  }

  const members = strings(syntax.members, '$.syntax.members')
  if (!members.length || new Set(members).size !== members.length) {
    invalid('$.syntax.members')
  }

  const delimiters = entries(
    syntax.delimiters,
    '$.syntax.delimiters',
    parseDelimiters
  )

  for (const member of Object.keys(delimiters)) {
    if (!members.includes(member)) invalid('$.syntax.delimiters.' + member)
  }

  const plugins = members.map((member, index) => {
    if (!identifier.test(member)) invalid(`$.syntax.members[${index}]`)

    return {
      member,
      key: `${group}/${member}`,
      delimiters: Object.hasOwn(delimiters, member)
        ? delimiters[member]
        : undefined
    }
  })

  return { group, plugins }
}

export type SyntaxContract = ReturnType<typeof parseSyntax>
