import { buildWorkspace } from '../../../../tools/workspace/build/workspace.ts'

await buildWorkspace({ packages: ['runtime-traq'] })
