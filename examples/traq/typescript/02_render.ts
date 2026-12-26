import { combine, createRuntime, v1 } from '@traq-flavored-markdown/traq'
import {
  createMessageRenderers,
  createMessageView
} from '@traq-flavored-markdown/traq/renderer'

const origin = 'https://q.example.test'
using runtime = await createRuntime()

using grammar = runtime.compile(v1)
const renderers = createMessageRenderers()
const view = createMessageView({ origin, renderers })

using parser = grammar.withOutput(
  combine({
    standard: view.standard(),
    condensed: view.condensed({ omitTrailingLinks: [] }),
    links: view.resourceLinks
  })
)

const source = `**Release notes**\n${origin}/files/00000000-0000-0000-0000-000000000001`
const message = parser.parse(source)
console.log('Standard:', message.standard)
console.log('Condensed:', message.condensed)
console.log('Resource links:', message.links)
