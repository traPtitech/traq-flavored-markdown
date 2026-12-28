import path from 'node:path'

import { repositoryRoot } from '../paths.ts'
import { captureProcess } from './process.ts'

let formatter: string | undefined

/** Go can select a newer toolchain than the one installed on PATH. */
export async function gofmtPath(): Promise<string> {
  if (formatter) return formatter

  const root = await captureProcess('go', ['env', 'GOROOT'], repositoryRoot)
  const executable = process.platform === 'win32' ? 'gofmt.exe' : 'gofmt'
  formatter = path.join(root.trim(), 'bin', executable)
  return formatter
}
