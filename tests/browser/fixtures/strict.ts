import { defineRenderPlugin, html } from '@traq-flavored-markdown/core/renderer'
import { definitions } from '@traq-flavored-markdown/plugin-extensions/nodes'
import { dom, trustedHTML } from '@traq-flavored-markdown/traq/adapters'
import { ast, createRuntime, v1 } from '@traq-flavored-markdown/traq/browser'
import {
  createHtmlRenderer,
  createMessageRenderers,
  createMessageView
} from '@traq-flavored-markdown/traq/renderer'

import { withDefaultAdapters } from '../../support/traq-markdown.ts'

const get = (id: string) => document.getElementById(id)!
declare const trustedTypes: {
  createPolicy(
    name: string,
    rules: { createHTML(input: string): string }
  ): { createHTML(input: string): object }
  isHTML(value: unknown): boolean
}

const policy = trustedTypes.createPolicy('test', {
  createHTML: markup => markup
})
const serialize = dom({ policy }).onMount(element => {
  const button = document.createElement('button')
  button.textContent = 'Mounted'
  element.append(button)
  return () => button.remove()
})

const runtime = await createRuntime()
const grammar = runtime.compile(v1)
const parser = grammar.withOutput(ast)
const renderers = createMessageRenderers(withDefaultAdapters({ serialize }))
const view = createMessageView({ origin: 'https://q.example.test', renderers })

const input = [
  '$\\frac{1}{2}$ :0xabc:',
  '$$\n\\sqrt{x}\n$$',
  '| left | right |\n| :--- | ---: |\n| one | two |',
  '```js\nconst answer = 42\n```',
  '<img src=x onerror="document.body.dataset.injected=1">'
].join('\n\n')
const content = grammar.withOutput(view.standard()).parse(input)
const condensed = grammar.withOutput(view.condensed()).parse('$x^2$')
const trusted = createHtmlRenderer({ serialize: trustedHTML(policy) }).render(
  parser.parse('**trusted**')
)

if (!trustedTypes.isHTML(content.html) || !trustedTypes.isHTML(trusted)) {
  throw new Error('A serializer lost its trusted value')
}

const first = content.mount(get('standard'))
content.mount(get('copy'))
condensed.mount(get('condensed'))
renderers.standard
  .render(parser.parse('$\\notDefined{<x>}$'))
  .mount(get('invalid'))

// A policy may remove the mounting attribute. The remaining TeX stays readable.
const filtered = createHtmlRenderer(
  withDefaultAdapters({
    serialize: dom({
      policy: {
        createHTML: input =>
          policy.createHTML(input.replace(/ data-tfm-math="[^"]*"/g, ''))
      }
    })
  })
)
filtered.render(parser.parse('$x^2$')).mount(get('filtered'))

const wrapped = createHtmlRenderer(
  withDefaultAdapters({
    serialize: dom({ policy }),
    plugins: [
      defineRenderPlugin(handlers => {
        handlers.wrap(definitions.InlineMath, (node, _ctx, next) => {
          if (node.data.tex === 'omit') return ''
          const child = next()
          return html.fragment(child, child)
        })
      })
    ]
  })
)
wrapped.render(parser.parse('$x$ $omit$')).mount(get('wrapped'))

get('reset').addEventListener('click', () => {
  condensed.mount(get('standard'))
  first.dispose()
})

runtime.dispose()
get('status').textContent = 'Ready'
