import {
  type Runtime,
  ast,
  combine,
  createRuntime,
  v1
} from '@traq-flavored-markdown/traq'

const publicMembers = {
  capabilities: true,
  compile: true,
  prepare: true,
  dispose: true,
  [Symbol.dispose]: true
} satisfies Record<keyof Runtime, true>

using runtime = await createRuntime()

for (const key of Reflect.ownKeys(publicMembers)) {
  if (!(key in runtime)) {
    throw new Error('Missing bundled runtime member: ' + String(key))
  }
}

for (const key of Reflect.ownKeys(runtime)) {
  if (!Object.hasOwn(publicMembers, key)) {
    throw new Error('Unexpected bundled runtime member: ' + String(key))
  }
}

using grammar = runtime.compile(v1)
let calls = 0
const count = ast.map(document => {
  calls++
  return document.nodeCount
})
const output = combine({
  document: ast,
  count,
  hasNodes: count.map(size => size > 0)
})

using parser = grammar.withOutput(output)
const parsed = parser.parse('# Heading')

if (parsed.document.children.length !== 1 || !parsed.hasNodes) {
  throw new Error('Expected one block from the bundled parser')
}

using processor = runtime.prepare(output)
const processed = processor.process(parsed.document)

if (processed.count !== parsed.count || !processed.hasNodes || calls !== 2) {
  throw new Error('Expected the shared count to run once per call')
}
