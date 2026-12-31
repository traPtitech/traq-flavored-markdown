export const quote = (value: string) =>
  JSON.stringify(value).replaceAll('$', '\\$')
export const indent = (value: string) => value.replace(/^(?=.)/gm, '    ')
