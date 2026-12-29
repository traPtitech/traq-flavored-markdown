import { buildWorkspace } from './build/workspace.ts'

const [flag, ...rest] = Bun.argv.slice(2)
if (
  rest.length ||
  (flag !== undefined &&
    flag !== '--check-generated' &&
    flag !== '--typescript')
) {
  throw new Error('usage: bun run build [--check-generated | --typescript]')
}

await buildWorkspace({
  mode:
    flag === '--typescript'
      ? 'typescript'
      : flag === '--check-generated'
        ? 'check-generated'
        : 'all'
})
