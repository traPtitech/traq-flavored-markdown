import { gofmtPath } from './infrastructure/go.ts'
import { captureProcess } from './infrastructure/process.ts'
import { repositoryRoot } from './paths.ts'

const args = Bun.argv.slice(2)
const check = args.length === 1 && args[0] === '--check'
if (!check && args.length !== 0) {
  throw new Error('usage: bun tools/workspace/gofmt.ts [--check]')
}

const goFilePaths = [
  ...new Bun.Glob('**/*.go').scanSync({
    cwd: repositoryRoot,
    onlyFiles: true
  })
]
  .map(file => file.replaceAll('\\', '/'))
  .filter(
    file => !/(?:^|\/)(?:\.git|\.private|node_modules|target)\//.test(file)
  )

const output = await captureProcess(
  await gofmtPath(),
  [check ? '-l' : '-w', ...goFilePaths],
  repositoryRoot
)

if (check && output.trim()) {
  console.error(output.trim())
  console.error('Run bun run format:go to fix these files.')
  throw new Error('Go files are not formatted')
}
