import { ast, createRuntime, v1 } from '@traq-flavored-markdown/traq/node'
import { definitions } from '@traq-flavored-markdown/traq/nodes'
import {
  createHtmlRenderer,
  defineRenderPlugin
} from '@traq-flavored-markdown/traq/renderer'

import { measure } from './measure.ts'

using runtime = await createRuntime()
using grammar = runtime.compile(v1)
using parser = grammar.withOutput(ast)
const renderer = createHtmlRenderer()

const withAncestors = createHtmlRenderer({
  plugins: [
    defineRenderPlugin(handlers => {
      handlers.wrap(definitions.Strong, (_, ctx, render) => {
        if (!ctx.ancestors.length) throw new Error('Expected paragraph')
        return render()
      })
    })
  ]
})

for (const [name, source] of [
  ['short', 'hello **world**'],
  ['wide', '**abc** '.repeat(400)],
  ['deep', '> '.repeat(48) + '**abc** '.repeat(100)]
] as const) {
  const doc = parser.parse(source)
  const nodes = [...doc.walk()]

  console.log(name, nodes.length, 'nodes')

  measure('schema', 300, () => {
    let count = 0

    for (const node of nodes) {
      if (doc.matches(node, definitions.Strong)) count++
    }

    return count
  })

  const iterations = name === 'short' ? 1500 : 20
  measure('render', iterations, () => renderer.render(doc).length)
  measure('ancestors', iterations, () => withAncestors.render(doc).length)
}
