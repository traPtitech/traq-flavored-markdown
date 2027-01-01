import { dependencyOrder } from '../dependency-graph.ts'

export type Task = {
  dependencies: readonly string[]
  run?: () => Promise<unknown>
}

export async function runTasks(
  tasks: ReadonlyMap<string, Task>,
  targets: readonly string[]
) {
  const dependencies = new Map(
    [...tasks].map(([name, task]) => [name, task.dependencies])
  )

  // Resolve every requested target before a task can clean an output directory.
  const order = dependencyOrder(dependencies, 'build task', targets)

  for (const name of order) await tasks.get(name)!.run?.()
}
