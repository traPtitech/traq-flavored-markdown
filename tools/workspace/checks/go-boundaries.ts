import { owners, workspaceOwners } from '../descriptor.ts'
import { publishedGoModule } from '../go-workspace.ts'
import { captureProcess } from '../infrastructure/process.ts'
import { type WorkspaceModule, workspaceModuleGraph } from '../module-graph.ts'
import { repositoryRoot } from '../paths.ts'

function goOwner(pkg: string) {
  return workspaceOwners.find(owner => {
    const prefix = `${publishedGoModule.path}/${owners[owner].directory}/go`
    return pkg === prefix || pkg.startsWith(prefix + '/')
  })
}

// The workspace has one distribution module. Production imports define the architectural boundaries.
export async function validateGoOwnership(root = repositoryRoot) {
  const imports = await captureProcess(
    'go',
    [
      'list',
      '-f',
      '{{.ImportPath}} {{join .Imports " "}}',
      './packages/...',
      '.'
    ],
    root,
    { env: { ...process.env, GOWORK: 'off' } }
  )

  return validateGoImports(imports)
}

export function validateGoImports(imports: string) {
  const modules: WorkspaceModule[] = []
  const root = publishedGoModule.path

  for (const line of imports.trim().split(/\r?\n/)) {
    const [name, ...paths] = line.trim().split(/\s+/)
    const dependencies = paths.filter(
      path => path === root || path.startsWith(root + '/')
    )

    // The root facade can compose any published package, but packages cannot import it.
    if (name === root) {
      for (const dependency of dependencies) {
        if (!goOwner(dependency)) {
          throw new Error('Unknown Go package: ' + dependency)
        }
      }

      continue
    }

    const owner = goOwner(name)
    if (!owner) throw new Error('Unknown Go package: ' + name)

    modules.push({ name, owner, dependencies })
  }

  return workspaceModuleGraph(modules)
}
