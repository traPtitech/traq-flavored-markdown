type DependencyGraph<Name extends string> = {
  order: Name[]
  dependencies: ReadonlyMap<Name, ReadonlySet<Name>>
  allows(source: Name, destination: Name): boolean
}

export function dependencyGraph<Name extends string>(
  entries: Iterable<readonly [Name, Iterable<Name>]>
): DependencyGraph<Name> {
  const dependencies = new Map<Name, ReadonlySet<Name>>()

  for (const [name, required] of entries) {
    if (dependencies.has(name)) throw new Error(`Duplicate package: ${name}`)

    dependencies.set(name, new Set(required))
  }

  const order: Name[] = []
  const active = new Set<Name>()
  const visited = new Set<Name>()

  function visit(name: Name) {
    if (active.has(name)) {
      throw new Error(`Circular package dependency: ${name}`)
    }

    if (visited.has(name)) return

    const required = dependencies.get(name)
    if (!required) throw new Error(`Unknown package dependency: ${name}`)

    active.add(name)
    for (const dependency of required) visit(dependency)
    active.delete(name)
    visited.add(name)
    order.push(name)
  }

  for (const name of dependencies.keys()) visit(name)

  const closure = new Map<Name, Set<Name>>()

  for (const name of order) {
    const allowed = new Set<Name>([name])

    for (const dependency of dependencies.get(name) ?? []) {
      allowed.add(dependency)

      for (const transitive of closure.get(dependency) ?? []) {
        allowed.add(transitive)
      }
    }

    closure.set(name, allowed)
  }

  return {
    order,
    dependencies,

    allows: (source, destination) =>
      closure.get(source)?.has(destination) ?? false
  }
}
