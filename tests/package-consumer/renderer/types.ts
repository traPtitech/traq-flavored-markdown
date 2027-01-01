import { type Document, defineNode } from '@traq-flavored-markdown/core'
import {
  type Html,
  type RenderContext,
  type RenderPlugin,
  RenderSession,
  createRenderer,
  defineRenderPlugin,
  html
} from '@traq-flavored-markdown/core/renderer'
import { definitions } from '@traq-flavored-markdown/plugin-commonmark/nodes'
import { createHtmlPlugin } from '@traq-flavored-markdown/plugin-commonmark/renderer'
import type { ReferenceResolver } from '@traq-flavored-markdown/plugin-traq/renderer'
import { v1 } from '@traq-flavored-markdown/profile-traq'
import { createAst } from '@traq-flavored-markdown/sdk/spi'
import {
  type RenderedContent,
  dom,
  trustedHTML
} from '@traq-flavored-markdown/traq/adapters'
import type { SynchronousSerializer } from '@traq-flavored-markdown/traq/renderer'

import * as rendering from '../../support/traq-markdown.ts'
import { createRuntime } from '../../support/traq-markdown.ts'

const runtime = await createRuntime(new Uint8Array())
using grammar = runtime.compile(v1)
using parser = grammar.withOutput(createAst(rendering.schema))

// @ts-expect-error A renderer's output must be synchronous.
rendering.createHtmlRenderer({ serialize: async markup => markup })
// @ts-expect-error Message views share the same synchronous output contract.
rendering.createMessageRenderers({ serialize: async markup => markup })
declare const sometimesAsync: (markup: string) => string | Promise<string>
// @ts-expect-error Every possible result must be synchronous.
rendering.createHtmlRenderer({ serialize: sometimesAsync })

function wrap<T>(serialize: SynchronousSerializer<T>) {
  return rendering.createHtmlRenderer<T>({ serialize })
}

const length: number = wrap(markup => markup.length).render(
  parser.parse('text')
)

void length
// @ts-expect-error Generic wrappers preserve the synchronous constraint.
wrap(async markup => markup)

const view = rendering.createHtmlRenderer()
const parsedDocument = parser.parse('text')
const result: string = view.render(parsedDocument)
const session = new RenderSession(parsedDocument)
const prepared = session.view({
  changes: [
    { kind: 'replaceChildren', node: parsedDocument.nodeAt(0), text: 'hello' }
  ]
})
view.render(prepared)
// @ts-expect-error Prepared views own their presentation choices.
view.render(prepared, { roots: [] })
session.view({
  changes: [
    {
      kind: 'replaceChildren',
      node: parsedDocument.nodeAt(0),
      // @ts-expect-error Child replacements are plain text.
      text: html.raw('trusted')
    }
  ]
})

rendering.createHtmlRenderer({
  labels: { image: undefined },
  links: { validate: undefined },
  images: { validate: undefined, domains: ['example.test'] },
  presentation: { rawHtml: undefined },
  code: undefined
})

rendering.createHtmlRenderer({
  images: { validate: () => true, domains: undefined }
})

// @ts-expect-error Image options accept one validation policy at a time.
rendering.createHtmlRenderer({ images: { validate: () => true, domains: [] } })

const messageOptions: rendering.MessageViewOptions = {
  origin: 'https://q.example.test',
  renderers: rendering.createMessageRenderers({
    plugins: {
      standard: [
        defineRenderPlugin(handlers =>
          handlers.wrap(definitions.Strong, (_node, _context, next) => next())
        )
      ],
      condensed: [
        defineRenderPlugin(handlers =>
          handlers.replace(definitions.Strong, (_node, context) =>
            context.renderChildren()
          )
        )
      ]
    }
  })
}

const messageView: rendering.MessageView =
  rendering.createMessageView(messageOptions)

const rich = rendering.createMessageRenderers({
  ...rendering.adapters.dom(dom()),
  plugins: { shared: [rendering.defineRenderPlugin(() => {})] }
})
rich.standard.render(parser.parse('text')).mount(document.body)

const message = messageView.prepare(parser.parse('text'))
const messageHtml: string = message.renderStandard()
const condensedHtml: string = message.renderCondensed()
const firstCardType: 'file' | 'message' | 'url' | undefined =
  message.resourceLinks[0]?.type
const trailing: boolean = message.endsWithStandaloneLink

type Trusted = { readonly trusted: string }
const policy = { createHTML: (trusted: string): Trusted => ({ trusted }) }
const trustedOptions: rendering.HtmlRendererOptions<Trusted> = {
  ...rendering.adapters.html,
  serialize: trustedHTML(policy)
}
const trusted: Trusted = grammar
  .withOutput(rendering.createHtmlRenderer(trustedOptions).output)
  .parse('test')

// @ts-expect-error Direct HTML policies cannot install DOM mount hooks.
rendering.adapters.dom(trustedHTML(policy))
// @ts-expect-error Policy results must be synchronous even inside mounted content.
dom({ policy: { createHTML: () => Promise.resolve('later') } })

const domOptions: rendering.MessageViewOptions<RenderedContent<Trusted>> = {
  origin: messageOptions.origin,
  renderers: rendering.createMessageRenderers(
    rendering.adapters.dom(dom({ policy }))
  )
}
const domView = rendering.createMessageView(domOptions)
const mounted: RenderedContent<Trusted> = grammar
  .withOutput(domView.standard())
  .parse('test')
// @ts-expect-error A non-string result requires its serializer.
const invalidOptions: rendering.MessageViewOptions<Trusted> = messageOptions
// @ts-expect-error Renderers expose their output as a separate definition.
grammar.withOutput(view)
void [trusted, mounted, invalidOptions]

declare const openDocument: Document
const openResult: string = view.render(openDocument)

const annotation = defineNode({ kind: 'custom::annotation', data: () => true })
const custom: RenderPlugin = defineRenderPlugin(handlers => {
  handlers.add(annotation, (_node, context) => context.renderChildren())
  handlers.replace(definitions.Link, (node, context) => {
    const destination: string = node.data.destination.url
    return html.fragment(destination, context.renderChildren())
  })

  // @ts-expect-error The node definition fixes the shape of the payload.
  handlers.replace(definitions.Text, node => node.data.destination.url)
  // @ts-expect-error Handlers return Html or text.
  handlers.add(annotation, () => [])
  // @ts-expect-error Registration requires a node definition.
  handlers.add('custom::annotation', () => '')
})

createRenderer([createHtmlPlugin(), custom])
// @ts-expect-error Lists compose captured plugins.
createRenderer([() => {}])

const resolve: ReferenceResolver = ({ id }) => ({
  href: '#' + id,
  highlight: id === 'me'
})

rendering.createHtmlRenderer({
  references: { resolve },
  math: { render: tex => tex },
  code: { highlight: code => ({ content: code }) },
  plugins: [
    defineRenderPlugin(handlers => {
      handlers.wrap(definitions.Link, (_node, _context, next) => next())
    })
  ]
})

declare const context: RenderContext
const renderedChildren: Html = context.renderChildren()

void [
  result,
  messageHtml,
  condensedHtml,
  firstCardType,
  trailing,
  openResult,
  renderedChildren
]

// @ts-expect-error Renderer composition expects a configuration function.
createRenderer(rendering.createHtmlRenderer())

// @ts-expect-error Select the standard or condensed message view.
messageView.render(parser.parse('text'))

// @ts-expect-error The parser selects the inline grammar.
view.renderInline(parser.parseInline('text'))

// @ts-expect-error Rendering requires a validated document.
view.render({ source: '', children: [] })
