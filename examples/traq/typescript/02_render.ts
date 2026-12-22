import { ast, createRuntime, v1 } from '@traq-flavored-markdown/traq'
import { createMessageView } from '@traq-flavored-markdown/traq/renderer'

const origin = 'https://q.example.test'
using runtime = await createRuntime()

using grammar = runtime.compile(v1)
using parser = grammar.withOutput(ast)
const view = createMessageView({ origin })

const source = `**Release notes**\n${origin}/files/00000000-0000-0000-0000-000000000001`
const message = view.prepare(parser.parse(source))
console.log('Standard:', message.renderStandard())
console.log('Condensed:', message.renderCondensed())
console.log('Resource links:', message.resourceLinks)
