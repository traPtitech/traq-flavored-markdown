import { evaluateUrlPolicy } from './html.js'

type Policy = (destination: string) => boolean

/** A prepared message shares decisions only across its own renderings. */
export class RenderCache {
  readonly #decisions = new Map<Policy, Map<string, boolean>>()

  resolve(policy: Policy, destination: string): boolean {
    let values = this.#decisions.get(policy)

    if (!values) {
      values = new Map()
      this.#decisions.set(policy, values)
    }

    const prior = values.get(destination)
    if (prior !== undefined) return prior

    const value = evaluateUrlPolicy(policy, destination)
    values.set(destination, value)
    return value
  }
}
