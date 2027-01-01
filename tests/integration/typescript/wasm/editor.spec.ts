import { createDocumentSchema } from '@traq-flavored-markdown/core'
import {
  type PreviewHandlers,
  analyzeForEditing,
  createMarkdownServices,
  definePreviewPlugin,
  describeSource,
  preview
} from '@traq-flavored-markdown/editor-traq'
import {
  definitions,
  names
} from '@traq-flavored-markdown/plugin-commonmark/nodes'
import { dom } from '@traq-flavored-markdown/profile-traq/adapters'
import { ast, v1 } from '@traq-flavored-markdown/traq'
import { file } from 'bun'
import { afterAll, expect, test } from 'bun:test'

import {
  createMessageRenderers,
  createRuntime
} from '../../../support/traq-markdown.ts'

const bytes = await file(
  new URL(import.meta.resolve('@traq-flavored-markdown/traq/parser.wasm'))
).bytes()

const runtime = await createRuntime(bytes)
const grammar = runtime.compile(v1)
const plain = grammar.withOutput(ast)
const parser = grammar.withOutput(ast.withSyntax())
afterAll(() => runtime.dispose())

test('editing ranges retain original Unicode, CRLF and accepted delimiters', () => {
  const source = '> 😀 **a\r\n> b**'
  const parsed = parser.parse(source)
  const analysis = analyzeForEditing(parsed)
  expect(parsed.children).toEqual(plain.parse(source).children)
  const strong = analysis.nodes.find(entry => entry.node.kind === names.Strong)!

  expect(
    strong.content.map(range => source.slice(range.from, range.to))
  ).toEqual(['a\r\n', 'b'])

  expect(
    strong.markers.flatMap(marker =>
      marker.ranges.map(range => source.slice(range.from, range.to))
    )
  ).toEqual(['**', '**'])

  expect(analyzeForEditing(parsed)).toBe(analysis)
  const [first] = analysis.lines
  if (!first) throw new Error('Expected the first editor line')

  expect(Object.isFrozen(first.containers)).toBe(true)
})

test('a quoted rule keeps distinct AST, separator and decoration ranges', () => {
  for (const newline of ['\n', '\r\n', '\r']) {
    const source = `> ---${newline}> foo`
    const editing = analyzeForEditing(parser.parse(source))
    const rule = editing.nodes.find(
      node => node.node.kind === names.ThematicBreak
    )

    expect(rule?.range).toEqual({ from: 2, to: source.indexOf('foo') })
    expect(rule?.markers).toEqual([
      { kind: 'separator', ranges: [{ from: 2, to: 5 + newline.length }] }
    ])
    expect(rule?.display.range).toEqual({ from: 2, to: 5 })
    expect(rule?.display.markers).toEqual([{ from: 2, to: 5 }])
    expect(editing.lines[1]?.quoteDepth).toBe(1)

    const rendered = describeSource(editing).nodes.find(
      node => node.kind === 'rule'
    )
    expect(rendered?.range).toBe(rule?.display.range)
    expect(rendered?.markers).toBe(rule?.display.markers)
  }
})

test('reference images render directly from the same document and keep detached definitions', () => {
  const parsed = parser.parse(
    '![alt][asset]\n\n[asset]: https://example.com/image.png'
  )

  const analysis = analyzeForEditing(parsed)
  const image = analysis.nodes.find(entry => entry.node.kind === names.Image)!

  const renderers = createMessageRenderers({
    images: { validate: () => true },
    serialize: dom()
  })
  const services = createMarkdownServices({
    parser,
    renderer: renderers.standard
  })
  const preview = services.render(parsed, image.node)
  const result = renderers.standard.render(parsed, { roots: [image.node] })

  expect(result.html).toContain('src="https://example.com/image.png"')
  expect(preview.key).toBeDefined()
  expect(preview.key).toBe(result.key)
  expect(preview.mount).toBeFunction()

  expect(analysis.detached[0]?.kind).toBe('definition')
  const foreign = parser.parse('x').children[0]
  if (!foreign) throw new Error('Expected a foreign node')

  expect(() => parsed.syntaxFor(foreign)).toThrow(/does not belong/)
})

test('line contexts preserve containers, lazy continuation, literal blocks and partial tabs', () => {
  const source = '> - a\r\n>   b\r\n>   ```\r\n>   code\r\n>   ```'
  const analysis = analyzeForEditing(parser.parse(source))

  expect(
    analysis.lines[0]?.containers.map(part => part.continuation).join('')
  ).toBe('>   ')

  expect(analysis.lines[0]?.containers[1]?.list).toEqual({
    marker: '-',
    next: '-',
    child: '-',
    leading: '',
    spacing: ' '
  })

  const lazyLine = analysis.lines[1]
  if (!lazyLine) throw new Error('Expected the lazy continuation line')

  expect(source.slice(lazyLine.contentFrom, lazyLine.to)).toBe('b')

  expect(analysis.lines.map(line => line.literal)).toEqual([
    false,
    false,
    true,
    true,
    true
  ])

  const lazy = analyzeForEditing(parser.parse('> - a\ncontinued'))

  expect(lazy.lines[1]).toMatchObject({
    quoteDepth: 1,
    indent: 4,
    contentFrom: 6
  })

  const partial = analyzeForEditing(parser.parse('- a\n\t**b**'))

  expect(partial.lines[1]?.containers[0]?.prefix).toMatchObject({
    columns: 2,
    text: '  '
  })

  expect(
    analyzeForEditing(parser.parse('- - x')).lines[0]?.containers
  ).toHaveLength(2)

  expect(
    analyzeForEditing(parser.parse('-')).lines[0]?.containers[0]?.continuation
  ).toBe('  ')

  const siblings = analyzeForEditing(parser.parse('> - a\n> - b'))
  expect(siblings.lines[1]?.containers).toHaveLength(2)
})

test('inline syntax capture and ordinary parsing remain independent', () => {
  const source = '***x*** $y$ :stamp:'
  const parsed = parser.parseInline(source)
  expect(parsed.children).toEqual(plain.parseInline(source).children)

  expect(
    parsed.syntaxFor(parsed.children[0]!)?.markers.map(marker => marker.kind)
  ).toEqual(['open', 'close'])

  const analysis = analyzeForEditing(parser.parse('before\ufffc **after**'))

  const strong = analysis.nodes.find(entry => entry.node.kind === names.Strong)!
  expect(strong.content).toEqual([{ from: 10, to: 15 }])
})

test('syntax capture observes source and work limits without poisoning its parser', () => {
  expect(() => parser.parse('x'.repeat(65537))).toThrow()

  for (const source of [
    '\0'.repeat(65536),
    ('> '.repeat(30) + '\0'.repeat(400) + '\r\n').repeat(128)
  ]) {
    try {
      parser.parse(source)
    } catch (error) {
      expect(error).toMatchObject({ code: 'resource_limit' })
    }

    expect(parser.parse('after').source.text).toBe('after')
  }
})

test('the final empty line remains literal only for an open root block', () => {
  for (const newline of ['\n', '\r\n', '\r']) {
    for (const marker of ['```', '$$']) {
      for (const tail of ['', ' ', '\t']) {
        const open = analyzeForEditing(
          parser.parse(`${marker}${newline}body${newline}${tail}`)
        )

        expect(open.lines.at(-1)!.literal).toBe(true)
      }

      const closed = analyzeForEditing(
        parser.parse(`${marker}${newline}body${newline}${marker}${newline}`)
      )

      expect(closed.lines.at(-1)!.literal).toBe(false)

      for (const [prefix, continuation] of [
        ['> ', '> '],
        ['- ', '  ']
      ]) {
        const nested = analyzeForEditing(
          parser.parse(
            `${prefix}${marker}${newline}${continuation}body${newline}`
          )
        )

        expect(nested.lines.at(-1)!.literal).toBe(false)
      }
    }

    const indented = analyzeForEditing(parser.parse(`    body${newline}`))

    expect(indented.lines.at(-1)!.literal).toBe(false)
  }
})

test('a preview configuration belongs to its services even when the parser shares a document', () => {
  const source = '**abc** ![alt](https://example.com/image.png)'
  const document = parser.parse(source)
  const { standard: renderer } = createMessageRenderers({
    serialize: dom()
  })
  const options = { parser: { parse: () => document }, renderer }
  let captured!: PreviewHandlers
  const custom = createMarkdownServices({
    ...options,
    plugins: [
      definePreviewPlugin(handlers => {
        captured = handlers
        handlers.replace(definitions.Strong, () =>
          preview.mark({ className: 'important' })
        )
        handlers.replace(definitions.Image, node => {
          expect(node.data.destination).toBe('https://example.com/image.png')
          return preview.source()
        })
      })
    ]
  })

  const result = custom.analyze(source)
  expect(custom.analyze(source)).toBe(result)
  expect(result.nodes).toMatchObject([
    { kind: 'style', className: 'important' }
  ])
  expect(createMarkdownServices(options).analyze(source).nodes).toMatchObject([
    { kind: 'style', className: 'strong' },
    { kind: 'rendered-inline' }
  ])

  expect(() => captured.replace(definitions.Strong, preview.source)).toThrow(
    /finished/
  )
  expect(() => preview.mark({ className: 'bad name' })).toThrow(/class name/)
  expect(() =>
    createMarkdownServices({
      parser,
      renderer,
      plugins: [
        definePreviewPlugin(handlers =>
          handlers.replace(definitions.Heading, () => preview.inline())
        )
      ]
    }).analyze('# invalid')
  ).toThrow(/inline node/)
})

test('preview plugins are captured once and later registrations win', () => {
  const { standard: renderer } = createMessageRenderers({ serialize: dom() })
  let calls = 0
  const shared = definePreviewPlugin(handlers => {
    calls++
    handlers.replace(definitions.Heading, preview.source)
  })
  const block = definePreviewPlugin(handlers => {
    handlers.replace(definitions.Heading, preview.block)
  })
  const plugins = [shared, block]
  const markdown = createMarkdownServices({ parser, renderer, plugins })
  plugins.reverse()

  expect(markdown.analyze('# x').nodes).toMatchObject([
    { kind: 'rendered-block' }
  ])
  expect(
    createMarkdownServices({ parser, renderer, plugins }).analyze('# x').nodes
  ).toEqual([])
  expect(calls).toBe(1)

  const invalid = definePreviewPlugin(handlers =>
    handlers.replace(definitions.Strong, preview.block)
  )

  expect(() =>
    createMarkdownServices({ parser, renderer, plugins: [invalid] }).analyze(
      '**x**'
    )
  ).toThrow(/block node/)
})

test('fixed previews are checked and captured during configuration', () => {
  const { standard: renderer } = createMessageRenderers({ serialize: dom() })
  const style = { kind: 'style' as const, className: 'custom' }
  const plugin = definePreviewPlugin(handlers =>
    handlers.replace(definitions.Strong, style)
  )
  style.className = 'changed'

  const services = createMarkdownServices({
    parser,
    renderer,
    plugins: [plugin]
  })
  expect(services.analyze('**x**').nodes).toMatchObject([
    { kind: 'style', className: 'custom' }
  ])

  expect(() =>
    definePreviewPlugin(handlers =>
      handlers.replace(definitions.Heading, preview.inline())
    )
  ).toThrow(/inline node/)
  expect(() => definePreviewPlugin(() => Promise.resolve())).toThrow(
    /synchronous/
  )
  expect(() => preview.inline({ revealOnArrow: 'other' as never })).toThrow(
    /revealOnArrow/
  )
  expect(() => preview.inline({ deleteBackward: 'other' as never })).toThrow(
    /deleteBackward/
  )
})

test('dynamic previews cannot change the node or source ranges', () => {
  const { standard: renderer } = createMessageRenderers({ serialize: dom() })
  const source = '**x**'
  const document = parser.parse(source)
  const options = { parser: { parse: () => document }, renderer }
  const [original] = createMarkdownServices(options).analyze(source).nodes
  const plugin = definePreviewPlugin(handlers => {
    handlers.replace(definitions.Strong, () => ({
      kind: 'style',
      className: 'custom',
      range: { from: 0, to: 999 },
      node: null,
      markers: [],
      extra: true
    }))
  })

  const [custom] = createMarkdownServices({
    ...options,
    plugins: [plugin]
  }).analyze(source).nodes

  if (original?.kind !== 'style') throw new Error('Expected a style preview')

  expect(custom).toEqual({ ...original, className: 'custom' })
  expect(custom?.node).toBe(original.node)
})

test('preview rules require the registered definition in the parsed document', () => {
  const { standard: renderer } = createMessageRenderers({ serialize: dom() })
  const otherStrong: typeof definitions.Strong = { ...definitions.Strong }
  const schema = createDocumentSchema({
    definitions: [definitions.Paragraph, otherStrong, definitions.Text]
  })
  const document = parser.parse('**x**').withSchema(schema)
  const plugin = definePreviewPlugin(handlers =>
    handlers.replace(definitions.Strong, preview.source())
  )
  const services = createMarkdownServices({
    parser: { parse: () => document },
    renderer,
    plugins: [plugin]
  })

  expect(() => services.analyze('**x**')).toThrow(/document schema/)
})

test('dynamic previews validate each selected result', () => {
  const { standard: renderer } = createMessageRenderers({ serialize: dom() })

  for (const value of [
    { kind: 'unknown' },
    { kind: 'style', className: 'bad name' },
    Promise.resolve(preview.source())
  ]) {
    const plugin = definePreviewPlugin(handlers =>
      handlers.replace(definitions.Strong, () => value as never)
    )
    const services = createMarkdownServices({
      parser,
      renderer,
      plugins: [plugin]
    })
    expect(() => services.analyze('**x**')).toThrow(/preview|synchronous/i)
  }
})

test('inline preview editing options are frozen when selected', () => {
  const { standard: renderer } = createMessageRenderers({
    serialize: dom()
  })
  const options = { deleteBackward: 'delete-grapheme' } as const
  const services = createMarkdownServices({
    parser,
    renderer,
    plugins: [
      definePreviewPlugin(handlers => {
        handlers.replace(definitions.Strong, () => preview.inline(options))
      })
    ]
  })

  const [node] = services.analyze('**abc**').nodes
  if (node?.kind !== 'rendered-inline') {
    throw new Error('Expected an inline preview')
  }
  expect(node.editing).toEqual(options)
  expect(node.editing).not.toBe(options)
  expect(Object.isFrozen(node.editing)).toBe(true)
})
