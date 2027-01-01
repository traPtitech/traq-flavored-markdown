import { quoted } from '../source.ts'

export function propertyKey(name: string) {
  // A literal __proto__ would set the object's prototype.
  return name === '__proto__' ? '[' + quoted(name) + ']' : quoted(name)
}
