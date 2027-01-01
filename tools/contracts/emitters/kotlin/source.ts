export const quote = (value: string) =>
  JSON.stringify(value).replaceAll('$', '\\$')

export function doubleLiteral(value: number) {
  const literal = Object.is(value, -0) ? '-0' : String(value)
  return /[.e]/i.test(literal) ? literal : literal + '.0'
}

export const indent = (value: string) => value.replace(/^(?=.)/gm, '    ')
