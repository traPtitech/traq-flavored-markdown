import type { Document } from '@traq-flavored-markdown/sdk'
import { file } from 'bun'
import { expect, test } from 'bun:test'

import structureFixtures from '../../../fixtures/document-structure.json' with { type: 'json' }
import {
  createHtmlRenderer,
  createProcessingRuntime,
  presets,
  schema
} from '../../../support/traq-markdown.ts'

const bytes = await file(
  new URL(import.meta.resolve('@traq-flavored-markdown/traq/parser.wasm'))
).bytes()

test('requested AST, host rendering and native consumers share one parse', async () => {
  const runtime = await createProcessingRuntime(bytes)

  try {
    const origin = 'https://q.example.test'

    const source =
      '**hello**\n\n' + origin + '/files/00000000-0000-0000-0000-000000000001'

    const parser = runtime.createParser(presets.traq.v1)
    const extractor = runtime.createMessageExtractor({ origin })
    const renderer = runtime.createPlainTextRenderer({ origin })
    const htmlRenderer = createHtmlRenderer()

    for (const inline of [false, true]) {
      const process = inline ? parser.processInline : parser.process
      const result = process(source, {
        ast: doc => doc,
        extraction: extractor.extract,
        text: renderer.render,
        html: htmlRenderer.render
      })
      const context = inline ? parser.parseInline(source) : parser.parse(source)

      expect(result.ast.children).toEqual(context.children)
      expect(result.extraction).toEqual(extractor.extract(context))
      expect(result.text).toBe(renderer.render(context))
      expect(result.html).toBe(htmlRenderer.render(context))
    }

    const preserved = runtime.createPlainTextRenderer({
      origin,
      whitespace: 'preserve'
    })

    const process = () =>
      parser.process('a\n\nb', {
        withBreaks: preserved.render,
        collapsed: renderer.render
      })
    const result = process()
    expect(result.withBreaks).toContain('\n')
    expect(result.collapsed).toBe('a b')
    renderer.dispose()
    expect(process).toThrow(/disposed/)
    expect(parser.parse(source).source.text).toBe(source)
  } finally {
    runtime.dispose()
  }
})

test('plain-text processing preserves authored RGB and RGBA stamp notation', async () => {
  const runtime = await createProcessingRuntime(bytes)

  try {
    const source =
      ':0xF00: :0xF008.rotate.small: :0xff000080: :0x00000001: :0xFFFFFFFF:'

    const document = runtime.createParser(presets.traq.v1).parseInline(source)
    const text = runtime.createPlainTextRenderer().render(document)
    expect(text).toBe(source)
  } finally {
    runtime.dispose()
  }
})

test('combined native results are bounded and the parser stays reusable', async () => {
  const runtime = await createProcessingRuntime(bytes)

  try {
    const parser = runtime.createParser(presets.traq.v1)
    const renderer = runtime.createPlainTextRenderer()

    for (const ast of [false, true]) {
      const outputs: Record<string, (doc: Document) => unknown> = {}
      const count = ast ? 17 : 18

      for (let index = 0; index < count; index++) {
        outputs[String(index)] = renderer.render
      }
      if (ast) outputs.ast = doc => doc

      expect(() => parser.process('x'.repeat(60_000), outputs)).toThrow(
        /output_bytes/
      )
    }

    const small = parser.parse('**after**')
    const text = renderer.render(small)
    expect(text).toBe('after')
  } finally {
    runtime.dispose()
  }
})

test('native Wasm operations follow the shared cross-language structure contract', async () => {
  const runtime = await createProcessingRuntime(bytes)

  try {
    const extractor = runtime.createMessageExtractor()
    const renderer = runtime.createPlainTextRenderer()

    for (const fixture of structureFixtures) {
      const document = () =>
        schema.withUnknownNodes().createDocument(fixture.document)

      for (const operation of [
        () => extractor.extract(document()),
        () => renderer.render(document())
      ]) {
        if (fixture.valid) {
          expect(operation, fixture.name).not.toThrow()
        } else {
          let failure: unknown

          try {
            operation()
          } catch (error) {
            failure = error
          }

          expect(failure, fixture.name).toMatchObject({
            code: 'invalid_document'
          })
        }
      }
    }
  } finally {
    runtime.dispose()
  }
})

test('native text rendering and extraction resolve omitted options and expose typed failures', async () => {
  const runtime = await createProcessingRuntime(bytes)

  try {
    const parser = runtime.createParser(presets.traq.v1)
    const extractor = runtime.createMessageExtractor()
    const renderer = runtime.createPlainTextRenderer()
    const document = parser.parse('**hello** world')
    expect(extractor.extract(document).messageMarkdown).toBe('**hello** world')
    expect(renderer.render(document)).toBe('hello world')
    renderer.dispose()

    try {
      renderer.render(document)
      throw new Error('Expected disposed error')
    } catch (error) {
      expect(error).toMatchObject({ code: 'disposed', operation: 'render' })
    }

    expect(extractor.extract(document).messageMarkdown).toBe(
      document.source.text
    )
  } finally {
    runtime.dispose()
  }
})

test('processing rejects malformed sibling spans without poisoning the extractor', async () => {
  const runtime = await createProcessingRuntime(bytes)

  try {
    const parser = runtime.createParser(presets.traq.v1)
    const extractor = runtime.createMessageExtractor({ origin: '' })

    const reference = (name: string) =>
      '!' +
      JSON.stringify({
        type: 'user',
        id: '00000000-0000-0000-0000-000000000001',
        raw: '@' + name
      })

    const document = parser.parseInline(
      reference('alice') + ' ' + reference('bob')
    )

    const { children } = document
    const source = document.source.text
    const reordered = { source, children: [...children].reverse() }
    const duplicated = {
      source,
      children: [...children, ...structuredClone(children)]
    }
    const last = children.at(-1)!
    const span = { ...last.span, start: children[0]!.span.end - 1 }
    const crossing = {
      source,
      children: [...children.slice(0, -1), { ...last, span }]
    }

    for (const candidate of [reordered, duplicated, crossing]) {
      expect(() => extractor.extract(schema.createDocument(candidate))).toThrow(
        /span/
      )
    }

    expect(extractor.extract(document).messageMarkdown).toBe('@alice @bob')
  } finally {
    runtime.dispose()
  }
})

test('processing consumes the supplied AST and returns metadata without rendering', async () => {
  const runtime = await createProcessingRuntime(bytes)
  const parser = runtime.createParser(presets.traq.v1)

  const extractor = runtime.createMessageExtractor({
    origin: 'https://q.example.test'
  })

  const source =
    '**!{"type":"user","id":"00000000-0000-0000-0000-000000000001","raw":"@alice"}**'

  const document = parser.parse(source)
  const original = structuredClone(document.children)
  const output = extractor.extract(document)

  expect(Object.keys(output).sort()).toEqual([
    'attachments',
    'citations',
    'messageMarkdown',
    'references'
  ])

  expect(output.messageMarkdown).toBe('**@alice**')
  expect(output.references.mentions.length).toBe(1)
  expect(extractor.extract(document)).toEqual(output)
  expect(document.children).toEqual(original)
  // @ts-expect-error This verifies that extract rejects source text at runtime.
  expect(() => extractor.extract(source)).toThrow()
  const root = document.children[0]!
  const invalid = {
    source,
    children: [{ ...root, span: { ...root.span, end: source.length + 1 } }]
  }
  expect(() => extractor.extract(invalid as unknown as Document)).toThrow()
  expect(extractor.extract(document)).toEqual(output)
})

test('one extractor accepts ASTs from different grammar versions', async () => {
  const runtime = await createProcessingRuntime(bytes)

  const parsers = new Map(
    [presets.commonmark, presets.traq.v1].map(version => [
      version,
      runtime.createParser(version)
    ])
  )

  const extractor = runtime.createMessageExtractor({ origin: '' })

  const source =
    '!{"type":"user","id":"00000000-0000-0000-0000-000000000001","raw":"@alice"}'

  for (const version of [
    presets.commonmark,
    presets.traq.v1,
    presets.commonmark
  ]) {
    const parser = parsers.get(version)
    if (!parser) throw new Error(`Missing parser: ${version}`)

    const output = extractor.extract(parser.parse(source))

    expect(output.references.mentions.length).toBe(
      version === presets.commonmark ? 0 : 1
    )
  }

  // @ts-expect-error Exercise the runtime boundary for a legacy string.
  expect(() => runtime.createParser('traq.unknown')).toThrow(
    /invalid|expected/i
  )
})

test('AST processing configuration and instances have independent lifetimes', async () => {
  const runtime = await createProcessingRuntime(bytes)

  try {
    const parser = runtime.createParser(presets.traq.v1)

    const source =
      'https://q.example.test/files/00000000-0000-0000-0000-000000000001'

    const document = parser.parse(`<${source}>`)
    const options = { origin: 'https://q.example.test' }
    const configured = runtime.createMessageExtractor(options)
    options.origin = 'changed'
    const plain = runtime.createMessageExtractor({ origin: '' })
    expect(configured.extract(document).attachments.length).toBe(1)
    expect(plain.extract(document).attachments.length).toBe(0)

    for (const options of [{ origin: 'x'.repeat(2049) }, { extra: true }]) {
      expect(() =>
        runtime.createMessageExtractor(options as { origin: string })
      ).toThrow()
    }

    const large = parser.parse('x'.repeat(60000))
    expect(plain.extract(large).messageMarkdown).toBe(large.source.text)
    configured.dispose()
    configured.dispose()
    expect(() => configured.extract(document)).toThrow(/disposed/)
    expect(plain.extract(document).messageMarkdown).toBe(`<${source}>`)
    runtime.dispose()
    expect(() => plain.extract(document)).toThrow(/disposed/)
    expect(() => runtime.createMessageExtractor({ origin: '' })).toThrow(
      /disposed/
    )
  } finally {
    runtime.dispose()
  }
})

test('processor configuration rejects accessors without evaluating them', async () => {
  using runtime = await createProcessingRuntime(bytes)
  let reads = 0
  const options = {
    get origin() {
      reads++
      return 'https://q.example.test'
    }
  }

  expect(() => runtime.createMessageExtractor(options)).toThrow(/accessors/)
  expect(() => runtime.createPlainTextRenderer(options)).toThrow(/accessors/)
  expect(reads).toBe(0)
})

test('only direct processing can use a consumer from another runtime', async () => {
  const owner = await createProcessingRuntime(bytes)
  const parserRuntime = await createProcessingRuntime(bytes)

  try {
    const parser = parserRuntime.createParser(presets.traq.v1)
    const renderer = owner.createPlainTextRenderer()
    const extractor = owner.createMessageExtractor()
    const source = '**hello**'
    const document = parser.parse(source)
    expect(renderer.render(document)).toBe('hello')
    expect(extractor.extract(document).messageMarkdown).toBe(source)
    expect(() => parser.process(source, { text: renderer.render })).toThrow(
      /Incompatible/
    )
    expect(() =>
      parser.process(source, { extraction: extractor.extract })
    ).toThrow(/Incompatible/)
    expect(
      parser.process(source, { text: doc => renderer.render(doc) }).text
    ).toBe('hello')
    owner.dispose()

    expect(() => renderer.render(document)).toThrow(/disposed/)
    expect(() => extractor.extract(document)).toThrow(/disposed/)
    expect(parser.parse(source).source.text).toBe(source)
  } finally {
    owner.dispose()
    parserRuntime.dispose()
  }
})

test('output names cannot silently lose symbol or non-enumerable keys', async () => {
  using runtime = await createProcessingRuntime(bytes)
  const parser = runtime.createParser(presets.traq.v1)
  const jobs = { text: () => 'visible', [Symbol()]: () => 'invisible' }
  const hidden = Object.defineProperty({ text: () => 'text' }, 'text', {
    enumerable: false
  })

  expect(() =>
    parser.process('x', jobs as Record<string, () => string>)
  ).toThrow(TypeError)
  expect(() => parser.process('x', hidden)).toThrow(TypeError)
})
