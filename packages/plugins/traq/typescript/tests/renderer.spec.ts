import { defineNode } from '@traq-flavored-markdown/core'
import {
  createRenderer,
  defineRenderPlugin
} from '@traq-flavored-markdown/core/renderer'
import { createDocument } from '@traq-flavored-markdown/core/spi'
import {
  definitions,
  names,
  schema
} from '@traq-flavored-markdown/plugin-traq/nodes'
import type {
  Reference,
  Stamp
} from '@traq-flavored-markdown/plugin-traq/nodes'
import { expect, test } from 'bun:test'

import { createHtmlPlugin } from '../src/renderer/index.js'
import type { TraqHtmlOptions } from '../src/renderer/types.js'

const view = (options: TraqHtmlOptions = {}) =>
  createRenderer(createHtmlPlugin(options))

const leaf = (kind: string, data: unknown, source = '') =>
  createDocument({
    schema,
    input: {
      source,
      children: [
        {
          kind,
          data,
          span: { start: 0, end: new TextEncoder().encode(source).length }
        }
      ]
    }
  })

const stamp = (
  kind: Stamp['kind'],
  effects: Stamp['effects'] = { animations: [], size: 'none' }
): Stamp => ({ kind, effects, literal: ':stamp:' })

test('standalone stamp handlers share resolver, URL and label behavior for names and users', () => {
  const renderer = view({
    resolveStamp: () => ({
      url: 'https://images.test/a"b.png',
      title: '<title>'
    })
  })

  for (const type of ['normal', 'user'] as const) {
    const output = renderer.render(
      leaf(names.Stamp, stamp({ type, name: 'alice' }))
    )

    expect(output).toStartWith('<img ')
    expect(output).toContain('src="https://images.test/a&quot;b.png"')
    expect(output).toContain('title=":&lt;title&gt;:"')
    expect(output).toContain(
      type === 'user' ? 'alt=":@alice:"' : 'alt=":alice:"'
    )
    expect(output).not.toContain(' style=')
  }

  const input = leaf(names.Stamp, stamp({ type: 'normal', name: 'wave' }))
  expect(view().render(input)).toBe(':stamp:')

  expect(
    view({ resolveStamp: () => ({ url: 'javascript:alert(1)' }) }).render(input)
  ).toBe(':stamp:')
})

test('standalone stamp handlers preserve parsed color variants and ordered effects', () => {
  const renderer = createRenderer([
    createHtmlPlugin(),
    defineRenderPlugin(handlers => {
      handlers.attributes(definitions.Stamp, { 'data-stamp': true })
    })
  ])

  expect(
    renderer.render(
      leaf(names.Stamp, stamp({ type: 'hex_color', rgb: 0x123456 }))
    )
  ).toContain('fill="#123456"')

  const hsl = stamp(
    { type: 'hsl_color', hue: 20, saturation: 30.5, lightness: 40 },
    { size: 'small', animations: ['conga', 'rotate'] }
  )

  const output = renderer.render(leaf(names.Stamp, hsl))
  expect(output).toContain('emoji-effect conga small')
  expect(output).toContain('emoji-effect rotate')
  expect(output).toContain('fill="hsl(20, 30.5%, 40%)"')
  expect(output.match(/<svg /g)).toHaveLength(2)
  expect(output.match(/<title>/g)).toHaveLength(1)
  expect(output.match(/aria-hidden="true"/g)).toHaveLength(1)
  expect(output.match(/data-stamp/g)).toHaveLength(1)
  expect(output).toMatch(/<svg [^>]*data-stamp>/)

  expect(() =>
    renderer.render(
      leaf(names.Stamp, {
        ...hsl,
        effects: { size: 'small', animations: ['unknown'] }
      })
    )
  ).toThrow(/payload/)
})

test('repeated conga effects scroll one decorative copy of a resolved image', () => {
  let calls = 0
  const renderer = view({
    resolveStamp() {
      calls++
      return { url: 'https://images.test/wave.png' }
    }
  })

  const wave = stamp(
    { type: 'normal', name: 'wave' },
    { size: 'large', animations: ['conga-inv', 'rotate', 'conga-inv'] }
  )

  const output = renderer.render(leaf(names.Stamp, wave))
  expect(calls).toBe(1)
  expect(output.match(/class="emoji-loop"/g)).toHaveLength(1)
  expect(output.match(/<img /g)).toHaveLength(2)
  expect(output.match(/alt=":wave:"/g)).toHaveLength(1)
  expect(output).toContain('alt="" hidden aria-hidden="true"')
})

test('RGBA stamp handlers retain all four bytes and reject invalid payload values', () => {
  const renderer = view()

  for (const [rgba, digits] of [
    [0, '00000000'],
    [1, '00000001'],
    [0x00aaff00, '00aaff00'],
    [0xff000088, 'ff000088'],
    [0xffffffff, 'ffffffff']
  ] as const) {
    const output = renderer.render(
      leaf(
        names.Stamp,
        stamp(
          { type: 'hex_rgba_color', rgba },
          { size: 'small', animations: ['rotate'] }
        )
      )
    )

    expect(output).toContain(`fill="#${digits}"`)
    expect(output).toContain(`aria-label=":0x${digits}:"`)
    expect(output).toContain(`<title>:0x${digits}:</title>`)
    expect(output).not.toContain(' style=')
    expect(output).toContain('emoji-effect rotate small')
  }

  for (const rgba of [-1, 1.5, 0x100000000, NaN, Infinity, undefined, null]) {
    expect(() =>
      renderer.render(
        leaf(names.Stamp, {
          literal: ':color:',
          kind: { type: 'hex_rgba_color', rgba },
          effects: { animations: [], size: 'none' }
        })
      )
    ).toThrow()
  }
})

test('standalone reference handlers use caller labels and reject unsafe links', () => {
  for (const type of ['user', 'group', 'channel'] as const) {
    const reference: Reference = { type, id: 'identity', label: '<label>' }
    const input = leaf(names.Reference, reference)

    const output = view({
      linkAttributes: { class: 'external' },
      resolveReference: () => ({ href: '#target', highlight: true })
    }).render(input)

    expect(output).toContain('href="#target"')
    expect(output).toContain('&lt;label&gt;')
    expect(output).toContain('message-' + type + '-link external')

    expect(() =>
      view({
        linkAttributes: { href: 'javascript:bad' },
        resolveReference: () => ({ href: '#target' })
      }).render(input)
    ).toThrow(/Conflicting HTML attribute/)

    expect(
      view({
        resolveReference: () => ({ href: 'javascript:alert(1)' })
      }).render(input)
    ).toBe('&lt;label&gt;')
  }
})

test('standalone spoiler handlers dispatch validated children and apply overlays', () => {
  const text = defineNode({
    kind: 'app.text',
    data: () => true,
    structure: {
      role: 'inline',
      children: { kind: 'leaf' }
    }
  })

  const renderer = createRenderer([
    createHtmlPlugin(),
    defineRenderPlugin(handlers => {
      handlers.add(text, (node, ctx) => ctx.document.source.slice(node.span))
    })
  ])

  const child = { kind: text.kind, data: {}, span: { start: 0, end: 1 } }

  const spoiler = {
    kind: definitions.Spoiler.kind,
    data: {},
    children: [child],
    span: { start: 0, end: 1 }
  }

  const document = createDocument({
    schema: schema.extend({ definitions: [text] }),
    input: { source: 'x', children: [spoiler] }
  })
  expect(renderer.render(document)).toBe('<span class="spoiler">x</span>')

  expect(
    renderer.render(document, {
      changes: [
        {
          kind: 'replaceChildren',
          node: document.children[0]!,
          text: '<replacement>'
        }
      ]
    })
  ).toBe('<span class="spoiler">&lt;replacement&gt;</span>')
})

test('stamp image URLs encode control bytes and render clean class names', () => {
  const renderer = view({
    resolveStamp: () => ({ url: 'https://images.test/a\tb\nc.png' })
  })

  const output = renderer.render(
    leaf(names.Stamp, stamp({ type: 'normal', name: 'wave' }))
  )
  expect(output).toContain('src="https://images.test/a%09b%0Ac.png"')
  expect(output).toContain('class="emoji message-emoji"')
})
