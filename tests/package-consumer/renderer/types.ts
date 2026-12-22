import { type Document, defineNode } from '@traq-flavored-markdown/core'
import {
  type RenderContext,
  type RenderPlugin,
  createRenderer
} from '@traq-flavored-markdown/core/renderer'
import { definitions } from '@traq-flavored-markdown/plugin-commonmark/nodes'
import { createHtmlPlugin } from '@traq-flavored-markdown/plugin-commonmark/renderer'
import type { ReferenceResolver } from '@traq-flavored-markdown/plugin-traq/renderer'
import { createAst } from '@traq-flavored-markdown/sdk/spi'

import * as rendering from '../../support/traq-markdown.ts'
import { createRuntime, presets } from '../../support/traq-markdown.ts'

const runtime = await createRuntime(new Uint8Array())
using grammar = runtime.compile(presets.traq.v1)
using parser = grammar.withOutput(createAst(rendering.schema))
const view = rendering.createHtmlRenderer()
const result: string = view.render(parser.parse('text'))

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
  configure({ standard, condensed }) {
    standard.wrap(definitions.Strong, (_node, _context, next) => next())
    condensed.replace(definitions.Strong, (_node, context) =>
      context.renderChildren()
    )
  }
}

const messageView: rendering.MessageView =
  rendering.createMessageView(messageOptions)

const message = parser.parse('text')
const messageHtml: string = messageView.renderStandard(message)
const condensedHtml: string = messageView.renderCondensed(message)
const firstCardType: 'file' | 'message' | 'url' | undefined =
  messageView.resourceLinks(message)[0]?.type
const trailing: boolean = messageView.endsWithStandaloneLink(message)

declare const openDocument: Document
const openResult: string = view.render(openDocument)

const annotation = defineNode('custom::annotation', () => true)
const custom: RenderPlugin = handlers => {
  createHtmlPlugin()(handlers)
  handlers.add(annotation, (_node, context) => context.renderChildren())
  handlers.replace(definitions.Link, (node, context) => {
    const destination: string = node.data.destination.url
    return context.escape(destination) + context.renderChildren()
  })

  // @ts-expect-error The node definition fixes the shape of the payload.
  handlers.replace(definitions.Text, node => node.data.destination.url)
  // @ts-expect-error Handlers return HTML strings.
  handlers.add(annotation, () => [])
  // @ts-expect-error Registration requires a node definition.
  handlers.add('custom::annotation', () => '')
}

createRenderer(custom)

const resolve: ReferenceResolver = ({ id }) => ({
  href: '#' + id,
  highlight: id === 'me'
})

rendering.createHtmlRenderer({
  references: { resolve },
  math: { render: tex => tex },
  code: { highlight: code => ({ kind: 'content', html: code }) },
  configure(handlers) {
    handlers.wrap(definitions.Link, (_node, _context, next) => next())
  }
})

declare const context: RenderContext
const renderedChildren: string = context.renderChildren()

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
