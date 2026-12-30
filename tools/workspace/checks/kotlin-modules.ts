import { readFileSync } from 'node:fs'

import {
  jsonArray,
  jsonObject,
  jsonString,
  parseJson
} from '../../infrastructure/json.ts'
import { owners, workspaceOwners } from '../descriptor.ts'
import { validateModules } from '../policy.ts'

export function validateKotlinModules(value: unknown) {
  const modules = jsonArray(value, 'Kotlin modules').map(input => {
    const module = jsonObject(input, 'Kotlin module')
    const name = jsonString(module.name, 'Kotlin project name')
    const owner = workspaceOwners.find(owner => owner === name)

    if (!owner || module.directory !== owners[owner].directory + '/kotlin') {
      throw new Error('Unrecognized Kotlin module: ' + name)
    }

    const dependencies = jsonArray(
      module.dependencies,
      name + '.dependencies'
    ).map(dependency => jsonString(dependency, name + ' dependency'))

    return { name, owner, dependencies }
  })

  if (modules.length === 0) {
    throw new Error('No production Kotlin modules found')
  }

  const names = new Set(modules.map(module => module.name))

  for (const module of modules) {
    for (const dependency of module.dependencies) {
      if (!names.has(dependency)) {
        throw new Error(
          module.name + ': unknown Kotlin dependency ' + dependency
        )
      }
    }
  }

  return validateModules(modules, false)
}

if (import.meta.main) {
  const graph = validateKotlinModules(
    parseJson(readFileSync(0, 'utf8'), 'Gradle production dependencies')
  )
  console.log(`Validated ${graph.order.length} production Kotlin modules`)
}
