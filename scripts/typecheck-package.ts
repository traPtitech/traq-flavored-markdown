import { tsc } from '../tools/workspace/tsc.ts'

// The build configuration restricts ambient types independently of the tests.
await tsc('-p', 'typescript/tsconfig.build.json', '--noEmit')
await tsc('-p', 'typescript/tsconfig.json', '--noEmit')
