import { runProcess } from './process.ts'

export function runScript(cwd: string, script: string, ...args: string[]) {
  return runProcess(Bun.argv[0], ['run', script, ...args], cwd, {
    timeoutMs: null
  })
}
