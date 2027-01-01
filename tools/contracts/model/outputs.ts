import path from 'node:path'

export type Output<Owner extends string> = Readonly<{
  owner: Owner
  path: string
  source: string
}>

export function outputPath(relative: string): string {
  const normalized = relative.replaceAll('\\', '/')
  if (
    path.isAbsolute(normalized) ||
    /[:\0]/.test(normalized) ||
    normalized.split('/').some(part => part === '..' || part === '.' || !part)
  ) {
    throw new Error('Invalid generated output path: ' + relative)
  }

  return normalized
}

/** A complete, deterministic set of generated sources for the selected owners. */
export class OutputPlan<Owner extends string> {
  constructor(private readonly isOwner: (owner: string) => owner is Owner) {}

  readonly #outputs = new Map<string, Output<Owner>>()
  readonly #pathsIgnoringCase = new Set<string>()
  readonly #owners = new Set<Owner>()

  get outputs(): ReadonlyMap<string, Output<Owner>> {
    return new Map(this.#outputs)
  }

  get owners(): ReadonlySet<Owner> {
    return new Set(this.#owners)
  }

  own(owner: Owner) {
    if (!this.isOwner(owner)) {
      throw new Error('Unknown output owner: ' + owner)
    }

    this.#owners.add(owner)
    return this
  }

  add(owner: Owner, relative: string, source: string) {
    const normalized = outputPath(relative)

    const key = normalized.toLowerCase()

    if (this.#pathsIgnoringCase.has(key)) {
      throw new Error('Duplicate generated output: ' + normalized)
    }

    this.own(owner)
    this.#pathsIgnoringCase.add(key)

    this.#outputs.set(
      normalized,
      Object.freeze({ owner, path: normalized, source })
    )

    return this
  }

  merge(other: OutputPlan<Owner>) {
    for (const output of other.#outputs.values()) {
      this.add(output.owner, output.path, output.source)
    }

    for (const owner of other.#owners) this.own(owner)
    return this
  }
}
