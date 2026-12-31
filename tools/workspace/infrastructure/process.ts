import { hasErrorCode } from './errors.ts'

type ProcessOptions = {
  env?: NodeJS.ProcessEnv
  /** null leaves the lifetime of an interactive build or test to the caller. */
  timeoutMs?: number | null
  log?: (message: string) => void
}

async function killProcessTree(pid: number) {
  if (process.platform === 'win32') {
    await Bun.spawn(['taskkill', '/pid', String(pid), '/T', '/F'], {
      stdout: 'ignore',
      stderr: 'ignore',
      windowsHide: true,
      timeout: 5000,
      killSignal: 'SIGKILL'
    }).exited

    return
  }

  try {
    process.kill(-pid, 'SIGKILL')
  } catch (error) {
    if (!hasErrorCode(error, 'ESRCH')) throw error
  }
}

/** Drain both pipes so a full stderr buffer cannot block stdout. */
async function executeProcess(
  command: string,
  args: string[],
  cwd: string,
  outputMode: 'capture' | 'inherit',
  { env, timeoutMs = 120_000, log }: ProcessOptions = {}
) {
  if (timeoutMs !== null && (!Number.isFinite(timeoutMs) || timeoutMs <= 0)) {
    throw new Error('Process timeout must be a positive number')
  }

  const label = JSON.stringify([command, ...args])
  log?.(`Starting ${label} in ${cwd}`)

  const started = performance.now()

  const child = Bun.spawn([command, ...args], {
    cwd,
    env,
    stdin: outputMode === 'inherit' ? 'inherit' : 'ignore',
    stdout: 'pipe',
    stderr: 'pipe',
    detached: timeoutMs !== null && process.platform !== 'win32',
    windowsHide: true
  })

  const readers = [child.stdout.getReader(), child.stderr.getReader()]
  const output = ['', '']

  const drain = async (index: number) => {
    const decoder = new TextDecoder()

    for (;;) {
      const { done, value } = await readers[index].read()
      if (done) break

      const text = decoder.decode(value, { stream: true })
      const combined = output[index] + text

      output[index] =
        outputMode === 'capture' && index === 0
          ? combined
          : combined.slice(-diagnosticTailCharacters)

      if (outputMode === 'inherit') {
        await (index === 0 ? Bun.stdout : Bun.stderr).write(value)
      }
    }

    output[index] += decoder.decode()
  }

  const completed = Promise.all([drain(0), drain(1), child.exited])

  const failure = (reason: string) =>
    new Error(`${label} ${reason} in ${cwd}\n${output.join('\n')}`)

  let timer: ReturnType<typeof setTimeout> | undefined

  const deadline = (limit: number) =>
    new Promise<null>(resolve => {
      timer = setTimeout(() => resolve(null), limit)
    })

  try {
    const result = await (timeoutMs === null
      ? completed
      : Promise.race([completed, deadline(timeoutMs)]))

    if (result === null) {
      try {
        await killProcessTree(child.pid)
      } finally {
        if (child.exitCode === null) child.kill('SIGKILL')

        await Promise.allSettled([
          child.exited,
          ...readers.map(reader => reader.cancel())
        ])
      }

      throw failure(`timed out after ${timeoutMs}ms`)
    }

    const [, , exitCode] = result
    if (exitCode !== 0) throw failure(`exited with code ${exitCode}`)

    log?.(
      `Finished ${label} in ${((performance.now() - started) / 1000).toFixed(2)}s`
    )

    return output[0]
  } finally {
    clearTimeout(timer)
  }
}

export const diagnosticTailCharacters = 16_384

export function captureProcess(
  command: string,
  args: string[],
  cwd: string,
  options: ProcessOptions = {}
) {
  return executeProcess(command, args, cwd, 'capture', options)
}

export async function runProcess(
  command: string,
  args: string[],
  cwd: string,
  options: ProcessOptions = {}
) {
  await executeProcess(command, args, cwd, 'inherit', options)
}
