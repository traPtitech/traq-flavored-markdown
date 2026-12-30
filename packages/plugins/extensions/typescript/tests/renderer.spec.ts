import { defineNode } from '@traq-flavored-markdown/core'
import {
  createRenderer,
  defineRenderPlugin,
  html
} from '@traq-flavored-markdown/core/renderer'
import {
  type DocumentTree as Document,
  type NodeInput as Node,
  createDocument
} from '@traq-flavored-markdown/core/spi'
import {
  definitions,
  names,
  schema
} from '@traq-flavored-markdown/plugin-extensions/nodes'
import { expect, test } from 'bun:test'

import { createHtmlPlugin } from '../src/renderer/index.js'
import { createMathRenderer } from '../src/renderer/math.js'

function document(): Document {
  const cell = (start: number): Node => ({
    kind: names.Cell,
    data: {},
    span: { start, end: start + 4 },
    children: [{ kind: 'text', data: {}, span: { start, end: start + 4 } }]
  })

  return {
    source: 'headbody',
    children: [
      {
        kind: names.Table,
        data: { alignments: ['right'] },
        span: { start: 0, end: 8 },
        children: [
          {
            kind: names.HeaderRow,
            data: {},
            span: { start: 0, end: 4 },
            children: [cell(0)]
          },
          {
            kind: names.Row,
            data: {},
            span: { start: 4, end: 8 },
            children: [cell(4)]
          }
        ]
      }
    ]
  }
}

test('table nodes share dispatch, ancestry, column alignment and node-bound plans', () => {
  const ancestry: string[][] = []

  const textDefinition = defineNode({
    kind: 'text',
    data: () => true,
    structure: {
      role: 'inline',
      children: { kind: 'leaf' }
    }
  })

  const view = createRenderer([
    createHtmlPlugin(),
    defineRenderPlugin(handlers => {
      handlers.add(textDefinition, (node, ctx) => {
        ancestry.push(ctx.ancestors.map(node => node.kind))
        return ctx.document.source.slice(node.span)
      })
      handlers.replace(definitions.Row, (_node, ctx) =>
        html.fragment(
          ctx.element('tr', { class: 'custom' }, ctx.renderChildren()),
          '\n'
        )
      )
    })
  ])
  const input = createDocument({
    schema: schema.extend({ definitions: [textDefinition] }),
    input: document()
  })
  const table = input.children[0]!
  const [header, body] = table.children
  const cell = header?.children[0]
  if (!body || !cell) throw new Error('Incomplete table fixture')

  expect(view.render(input)).toContain('<th class="tfm-align-right">head</th>')
  expect(view.render(input)).toContain('<tr class="custom">')
  expect(ancestry[0]).toEqual([names.Table, names.HeaderRow, names.Cell])

  expect(
    view.render(input, { changes: [{ kind: 'omit', node: body }] })
  ).not.toContain('<tbody>')

  expect(
    view.render(input, {
      changes: [{ kind: 'replaceChildren', node: cell, text: '<replacement>' }]
    })
  ).toContain('>&lt;replacement&gt;</th>')

  expect(
    view.render(input, {
      changes: [{ kind: 'replaceChildren', node: table, text: '<whole table>' }]
    })
  ).toBe('<table>\n&lt;whole table&gt;</table>\n')
})

test('custom math adapters are optional and missing adapters preserve escaped source', () => {
  const input = {
    source: '$<x>$',
    children: [
      {
        kind: names.InlineMath,
        data: { tex: '<x>' },
        span: { start: 0, end: 5 }
      }
    ]
  }

  expect(
    createRenderer(createHtmlPlugin()).render(createDocument({ schema, input }))
  ).toBe('$&lt;x&gt;$')

  const seen: unknown[][] = []

  const custom = createHtmlPlugin({
    math: (tex, displayMode, ctx) => {
      seen.push([tex, displayMode])
      return ctx.element('span', { class: 'formula' }, tex)
    }
  })

  expect(createRenderer(custom).render(createDocument({ schema, input }))).toBe(
    '<span class="formula">&lt;x&gt;</span>'
  )

  expect(seen).toEqual([['<x>', false]])

  const text = createHtmlPlugin({ math: () => '<math />' })
  expect(createRenderer(text).render(createDocument({ schema, input }))).toBe(
    '&lt;math /&gt;'
  )
})

test('KaTeX global definitions stay within the expression being rendered', () => {
  const macros = { '\\sample': 'x' }
  const math = createMathRenderer({ macros, output: 'html' })
  const renderer = createRenderer(createHtmlPlugin({ math }))
  const render = (tex: string) => {
    const source = '$' + tex + '$'
    const document = createDocument({
      schema,
      input: {
        source,
        children: [
          {
            kind: names.InlineMath,
            data: { tex },
            span: { start: 0, end: source.length }
          }
        ]
      }
    })
    return renderer.render(document)
  }
  const initial = render('\\sample')
  const redefined = render('\\gdef\\sample{y}\\sample')

  expect(redefined).not.toBe(initial)
  expect(redefined).toContain('>y<')
  expect(render('\\sample')).toBe(initial)
  expect(macros).toEqual({ '\\sample': 'x' })
})
