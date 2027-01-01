const keywords = new Set(
  'break default func interface select case defer go map struct chan else goto package switch const fallthrough if range type continue for import return var'.split(
    ' '
  )
)

export function goIdentifier(name: string) {
  if (
    !/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) ||
    keywords.has(name) ||
    name === '_'
  ) {
    throw new Error('Invalid Go identifier: ' + name)
  }

  return name
}

export class GoNames {
  readonly #names = new Set<string>()

  readonly scope: string

  constructor(scope: string) {
    this.scope = scope
  }

  check(name: string) {
    goIdentifier(name)

    if (this.#names.has(name)) {
      throw new Error(`Conflicting Go identifier ${name} in ${this.scope}`)
    }
  }

  add(name: string) {
    this.check(name)
    this.#names.add(name)
    return name
  }
}

const initialisms = new Map([
  ['id', 'ID'],
  ['url', 'URL'],
  ['urls', 'URLs'],
  ['html', 'HTML'],
  ['json', 'JSON'],
  ['utf8', 'UTF8'],
  ['rgb', 'RGB'],
  ['rgba', 'RGBA'],
  ['hsl', 'HSL']
])

const capitalize = (part: string) =>
  initialisms.get(part.toLowerCase()) ??
  part.charAt(0).toUpperCase() + part.slice(1)

export const fieldName = (name: string) =>
  goIdentifier(
    name
      .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
      .split('_')
      .filter(Boolean)
      .map(capitalize)
      .join('')
  )

const symbols = new Map([
  ['*', 'Asterisk'],
  ['-', 'Dash'],
  ['+', 'Plus'],
  ['.', 'Period'],
  [')', 'Parenthesis']
])

export const enumName = (value: string) =>
  (symbols.get(value) ??
    value
      .split(/[^A-Za-z0-9]+/)
      .filter(Boolean)
      .map(capitalize)
      .join('')) ||
  'Empty'
