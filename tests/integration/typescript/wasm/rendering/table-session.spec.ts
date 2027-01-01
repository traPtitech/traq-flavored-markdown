import { createDocumentSchema } from '@traq-flavored-markdown/core'
import { defineRenderPlugin, html } from '@traq-flavored-markdown/core/renderer'
import {
  definitions as commonDefinitions,
  names as commonNames
} from '@traq-flavored-markdown/plugin-commonmark/nodes'
import {
  definitions,
  names
} from '@traq-flavored-markdown/plugin-extensions/nodes'
import { type NodeVariant } from '@traq-flavored-markdown/profile-traq/nodes'
import { expect, test } from 'bun:test'

import {
  createHtmlRenderer,
  createMessageRenderers,
  createMessageView,
  definitions as sdkDefinitions
} from '../../../../support/traq-markdown.ts'
import { parser } from './setup.js'

test('table rows and cells participate in ancestry, handler replacement and render plans', () => {
  const document = parser.parse('| head |\n| - |\n| body |')
  const table = document.children[0]
  const [header, body] = table?.children ?? []
  const cell = header?.children?.[0]
  if (!header || !body || !cell) throw new Error('Incomplete table fixture')
  const ancestry: string[][] = []

  const view = createHtmlRenderer({
    plugins: [
      defineRenderPlugin(handlers => {
        handlers.wrap(commonDefinitions.Text, (_node, context, next) => {
          ancestry.push(context.ancestors.map(parent => parent.kind))
          return next()
        })

        handlers.replace(definitions.Row, (_node, ctx) =>
          html.fragment(
            ctx.element('tr', { class: 'custom' }, ctx.renderChildren()),
            '\n'
          )
        )
      })
    ]
  })

  expect(view.render(document)).toContain('<tr class="custom">')
  expect(ancestry[0]).toEqual([names.Table, header.kind, names.Cell])

  expect(
    view.render(document, { changes: [{ kind: 'omit', node: body }] })
  ).not.toContain('>body<')

  expect(
    view.render(document, {
      changes: [{ kind: 'replaceChildren', node: cell, text: '<replacement>' }]
    })
  ).toContain('<th>&lt;replacement&gt;</th>')

  expect(cell.children?.[0]?.kind).toBe(commonNames.Text)
})

test('both message views use the canonical table with a custom schema', () => {
  const document = parser.parse('| head |\n| - |\n| body |')
  const schema = createDocumentSchema<NodeVariant>({
    definitions: Object.values(sdkDefinitions)
  })
  const input = document.withSchema(schema)
  const view = createMessageView({
    origin: 'https://q.example.test',
    renderers: createMessageRenderers()
  })
  const message = view.prepare(input)

  expect(message.renderStandard()).toContain('<th>head</th>')
  expect(message.renderCondensed()).toContain('head')
})
