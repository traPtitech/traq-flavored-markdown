import { createRuntime, v1 } from '@traq-flavored-markdown/traq'
import { createMessageView } from '@traq-flavored-markdown/traq/renderer'

const origin = 'https://q.example.test'
using runtime = await createRuntime()

const parser = runtime.createParser(v1)
const view = createMessageView({ origin })

const source = `**Release notes**\n${origin}/files/00000000-0000-0000-0000-000000000001`
const document = parser.parse(source)
console.log('Standard:', view.renderStandard(document))
console.log('Condensed:', view.renderCondensed(document))
console.log('Resource links:', view.resourceLinks(document))
