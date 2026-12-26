import { tsc } from '../tools/workspace/tsc.ts'

await tsc(...Bun.argv.slice(2))
