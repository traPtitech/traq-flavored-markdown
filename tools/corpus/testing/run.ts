import { runProcess } from '../../workspace/infrastructure/process.ts'
import { corpusRoot } from '../../workspace/paths.ts'
import { discoverTests, groupTests } from '../../workspace/testing/discovery.ts'

const filesFor = groupTests(discoverTests())
const files = filesFor('corpus', corpusRoot)

await runProcess(Bun.argv[0], ['test', ...files], corpusRoot)
