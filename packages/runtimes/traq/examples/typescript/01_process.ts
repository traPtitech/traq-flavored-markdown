import { v1 } from '@traq-flavored-markdown/profile-traq'

import { loadRuntime } from './runtime.js'

const origin = 'https://q.example.test'
const source = `**Release notes**\n\n${origin}/files/00000000-0000-0000-0000-000000000001`
const runtime = await loadRuntime()

try {
  const processor = runtime.createProcessor(runtime.grammar(v1), { origin })
  const { extraction, plainText } = processor.process(source)

  console.log('Attachments:', extraction.attachments)
  console.log('Plain text:', plainText)
} finally {
  runtime.dispose()
}
