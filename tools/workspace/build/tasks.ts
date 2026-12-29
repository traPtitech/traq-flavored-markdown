export type Task = {
  dependencies: readonly string[]
  run: () => Promise<unknown>
}

// Validate the entire reachable graph before any task can clean an output directory.
function planTasks(
  tasks: ReadonlyMap<string, Task>,
  targets: readonly string[]
) {
  const plan = new Map<string, Task>()
  const active = new Set<string>()

  function visit(name: string): void {
    if (plan.has(name)) return

    if (active.has(name)) {
      throw new Error('Build task cycle: ' + [...active, name].join(' -> '))
    }

    const task = tasks.get(name)
    if (!task) throw new Error('Unknown build task: ' + name)

    active.add(name)
    for (const dependency of task.dependencies) visit(dependency)

    active.delete(name)
    plan.set(name, task)
  }

  for (const target of targets) visit(target)
  return plan.values()
}

export async function runTasks(
  tasks: ReadonlyMap<string, Task>,
  targets: readonly string[]
) {
  for (const task of planTasks(tasks, targets)) await task.run()
}
