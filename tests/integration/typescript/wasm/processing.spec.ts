import { createDocument } from '@traq-flavored-markdown/core/spi'
import {
  type Document,
  type Output,
  type PlainTextRendererOptions,
  ast,
  combine,
  commonmark,
  extractMessage,
  plainText,
  v1
} from '@traq-flavored-markdown/traq'
import { file } from 'bun'
import { expect, test } from 'bun:test'

import structureFixtures from '../../../fixtures/document-structure.json' with { type: 'json' }
import plainTextOptions from '../../../fixtures/traq/plain-text-options.json' with { type: 'json' }
import plainTextFixtures from '../../../fixtures/traq/processing-plain-text.json' with { type: 'json' }
import {
  createHtmlRenderer,
  createProcessingRuntime,
  schema
} from '../../../support/traq-markdown.ts'

const bytes = await file(
  new URL(import.meta.resolve('@traq-flavored-markdown/traq/parser.wasm'))
).bytes()

test('requested AST, host rendering and native consumers share one parse', async () => {
  using runtime = await createProcessingRuntime(bytes)

  const origin = 'https://q.example.test'

  const source =
    '**hello**\n\n' + origin + '/files/00000000-0000-0000-0000-000000000001'

  const grammar = runtime.compile(v1)
  const documents = grammar.withOutput(ast)
  const extraction = extractMessage({ origin })
  const collapsed = plainText({ origin })
  using processor = runtime.prepare(combine({ extraction, text: collapsed }))
  const htmlRenderer = createHtmlRenderer()
  const parser = grammar.withOutput(
    combine({
      ast,
      extraction,
      text: collapsed,
      html: htmlRenderer.output
    })
  )

  for (const mode of ['parse', 'parseInline'] as const) {
    const result = parser[mode](source)
    const context = documents[mode](source)
    expect(result.ast.children).toEqual(context.children)
    const processed = processor.process(context)
    expect(result.extraction).toEqual(processed.extraction)
    expect(result.text).toBe(processed.text)
    expect(result.html).toBe(htmlRenderer.render(context))
  }

  const withBreaks = plainText({
    origin,
    whitespace: 'preserve'
  })
  const outputs = combine({ withBreaks, collapsed })
  const text = grammar.withOutput(outputs)
  const result = text.parse('a\n\nb')
  expect(result.withBreaks).toContain('\n')
  expect(result.collapsed).toBe('a b')

  processor.dispose()
  expect(text.parse('a\n\nb')).toEqual(result)
  expect(grammar.withOutput(outputs).parse('a\n\nb')).toEqual(result)
  expect(documents.parse(source).source.text).toBe(source)
})

test('a processor uses the supplied tree and preserves syntax across compatible views', async () => {
  using runtime = await createProcessingRuntime(bytes)
  using processor = runtime.prepare(
    combine({ document: ast, text: plainText() })
  )
  const input = createDocument({
    schema,
    input: {
      source: 'source',
      children: [
        {
          kind: 'commonmark.text',
          span: { start: 0, end: 6 },
          data: { value: 'replacement' }
        }
      ]
    }
  })

  const result = processor.process(input)
  expect(result.document).toBe(input)
  expect(result.text).toBe('replacement')

  using grammar = runtime.compile(v1)
  using parser = grammar.withOutput(ast.withSyntax())
  const original = parser.parseInline('**kept**')
  const compatible = original.withSchema(schema.withUnknownNodes())
  using syntax = runtime.prepare(ast.withSyntax())
  const restored = syntax.process(compatible)
  expect(restored.children).toBe(original.children)
  expect(restored.syntaxFor(original.children[0]!)).toBe(
    original.syntaxFor(original.children[0]!)
  )
})

test('plain-text settings match the shared rendering cases', async () => {
  using runtime = await createProcessingRuntime(bytes)
  using grammar = runtime.compile(v1)

  for (const { source, options, expected } of plainTextOptions) {
    using parser = grammar.withOutput(
      plainText(options as PlainTextRendererOptions)
    )
    expect(parser.parse(source), source).toBe(expected)
  }
})

test('a notification preview stays masked alongside a revealed view and extraction', async () => {
  using runtime = await createProcessingRuntime(bytes)
  using grammar = runtime.compile(v1)
  const origin = 'https://q.example.test'
  const id = '00000000-0000-0000-0000-000000000001'
  const source = `**News**  !!secret!!\n\n${origin}/files/${id}`

  using parser = grammar.withOutput(
    combine({
      preview: plainText({ origin }),
      detail: plainText({
        origin,
        spoilers: 'reveal',
        lineBreaks: 'preserve',
        attachmentLabel: '[file]'
      }),
      message: extractMessage({ origin }),
      external: extractMessage()
    })
  )

  const { preview, detail, message, external } = parser.parse(source)
  expect(preview).toBe('News ██████ [添付ファイル]')
  expect(detail).toBe('News secret\n[file]\n')
  expect(external.attachments).toEqual([])
  expect(external.messageMarkdown).toBe(source)
  expect(message.attachments).toEqual([id])
  expect(message.messageMarkdown).toBe('**News**  !!secret!!\n\n[添付ファイル]')
})

test('plain-text rendering matches the shared traQ v1 fixtures', async () => {
  const options = { origin: 'https://q.example.test' }
  const output = plainText(options)
  using runtime = await createProcessingRuntime(bytes)
  const parser = runtime
    .compile(v1)
    .withOutput(combine({ document: ast, text: output }))
  using processor = runtime.prepare(output)

  expect(plainTextFixtures).toHaveLength(787)

  for (const { name, source, plainText: expected } of plainTextFixtures) {
    const { document, text } = parser.parse(source)
    expect(text, name).toBe(expected)
    expect(processor.process(document), name).toBe(expected)
  }
})

test('plain-text processing preserves authored RGB and RGBA stamp notation', async () => {
  using runtime = await createProcessingRuntime(bytes)

  const source =
    ':0xF00: :0xF008.rotate.small: :0xff000080: :0x00000001: :0xFFFFFFFF:'

  const document = runtime.compile(v1).withOutput(ast).parseInline(source)
  const text = runtime.prepare(plainText()).process(document)
  expect(text).toBe(source)
})

test('combined native results share a size budget and recover from overflow', async () => {
  using runtime = await createProcessingRuntime(bytes)
  const grammar = runtime.compile(v1)
  const source = 'x'.repeat(60_000)
  const shared = plainText()
  const aliases: Record<string, Output<string>> = {}

  for (let index = 0; index < 18; index++) {
    aliases[String(index)] = shared
  }

  const once = grammar.withOutput(combine(aliases))
  expect(once.parse(source)['17']).toBe(source)
  using reader = grammar.withOutput(ast)
  const document = reader.parse(source)

  for (const includeDocument of [false, true]) {
    const outputs: Record<string, Output<unknown>> = {}
    const count = includeDocument ? 17 : 18

    for (let index = 0; index < count; index++) {
      outputs[String(index)] = plainText({
        origin: `https://q${index}.example.test`
      })
    }

    if (includeDocument) outputs.ast = ast

    const output = combine(outputs)
    using parser = grammar.withOutput(output)
    expect(() => parser.parse(source)).toThrow(/output_bytes/)
    expect(parser.parse('**after**')['0']).toBe('after')

    using processor = runtime.prepare(output)
    if (includeDocument) {
      // An existing document takes no space in the result frame.
      expect(processor.process(document).ast).toBe(document)
    } else {
      expect(() => processor.process(document)).toThrow(/output_bytes/)
    }

    expect(processor.process(reader.parse('**after**'))['0']).toBe('after')
  }
})

test('native Wasm operations follow the shared cross-language structure contract', async () => {
  using runtime = await createProcessingRuntime(bytes)

  const extraction = extractMessage()
  const text = plainText()
  using extractor = runtime.prepare(extraction)
  using renderer = runtime.prepare(text)
  using processor = runtime.prepare(combine({ extraction, text }))

  for (const fixture of structureFixtures) {
    const document = () =>
      createDocument({
        schema: schema.withUnknownNodes(),
        input: fixture.document
      })

    for (const operation of [
      () => extractor.process(document()),
      () => renderer.process(document()),
      () => processor.process(document())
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
})

test('native text rendering and extraction resolve omitted options and expose typed failures', async () => {
  using runtime = await createProcessingRuntime(bytes)

  const parser = runtime.compile(v1).withOutput(ast)
  using extractor = runtime.prepare(extractMessage())
  using renderer = runtime.prepare(plainText())
  const document = parser.parse('**hello** world')
  expect(extractor.process(document).messageMarkdown).toBe('**hello** world')
  expect(renderer.process(document)).toBe('hello world')
  renderer.dispose()

  try {
    renderer.process(document)
    throw new Error('Expected disposed error')
  } catch (error) {
    expect(error).toMatchObject({ code: 'disposed', operation: 'process' })
  }

  expect(extractor.process(document).messageMarkdown).toBe(document.source.text)
})

test('processing rejects malformed sibling spans without poisoning the extractor', async () => {
  using runtime = await createProcessingRuntime(bytes)

  const parser = runtime.compile(v1).withOutput(ast)
  using extractor = runtime.prepare(extractMessage({ origin: '' }))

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
    expect(() =>
      extractor.process(createDocument({ schema, input: candidate }))
    ).toThrow(/span/)
  }

  expect(extractor.process(document).messageMarkdown).toBe('@alice @bob')
})

test('processing consumes the supplied AST and returns metadata without rendering', async () => {
  using runtime = await createProcessingRuntime(bytes)
  const parser = runtime.compile(v1).withOutput(ast)

  using extractor = runtime.prepare(
    extractMessage({
      origin: 'https://q.example.test'
    })
  )

  const source =
    '**!{"type":"user","id":"00000000-0000-0000-0000-000000000001","raw":"@alice"}**'

  const document = parser.parse(source)
  const original = structuredClone(document.children)
  const output = extractor.process(document)

  expect(Object.keys(output).sort()).toEqual([
    'attachments',
    'citations',
    'messageMarkdown',
    'references'
  ])

  expect(output.messageMarkdown).toBe('**@alice**')
  expect(output.references.mentions.length).toBe(1)
  expect(extractor.process(document)).toEqual(output)
  expect(document.children).toEqual(original)
  // @ts-expect-error This verifies that process rejects source text at runtime.
  expect(() => extractor.process(source)).toThrow()
  const root = document.children[0]!
  const invalid = {
    source,
    children: [{ ...root, span: { ...root.span, end: source.length + 1 } }]
  }
  expect(() => extractor.process(invalid as unknown as Document)).toThrow()
  expect(extractor.process(document)).toEqual(output)
})

test('one extractor accepts ASTs from different grammar versions', async () => {
  using runtime = await createProcessingRuntime(bytes)

  const parsers = new Map(
    [commonmark, v1].map(version => [
      version,
      runtime.compile(version).withOutput(ast)
    ])
  )

  using extractor = runtime.prepare(extractMessage({ origin: '' }))

  const source =
    '!{"type":"user","id":"00000000-0000-0000-0000-000000000001","raw":"@alice"}'

  for (const version of [commonmark, v1, commonmark]) {
    const parser = parsers.get(version)
    if (!parser) throw new Error(`Missing parser: ${version}`)

    const output = extractor.process(parser.parse(source))

    expect(output.references.mentions.length).toBe(
      version === commonmark ? 0 : 1
    )
  }

  // @ts-expect-error Exercise the runtime boundary for a legacy string.
  expect(() => runtime.compile('traq.unknown')).toThrow(/invalid|expected/i)
})

test('AST processing configuration and instances have independent lifetimes', async () => {
  using runtime = await createProcessingRuntime(bytes)

  const parser = runtime.compile(v1).withOutput(ast)

  const source =
    'https://q.example.test/files/00000000-0000-0000-0000-000000000001'

  const document = parser.parse(`<${source}>`)
  const options = { origin: 'https://q.example.test' }
  using configured = runtime.prepare(extractMessage(options))
  options.origin = 'changed'
  using plain = runtime.prepare(extractMessage())
  expect(configured.process(document).attachments.length).toBe(1)
  expect(plain.process(document).attachments.length).toBe(0)

  expect(() => extractMessage({ origin: '猫'.repeat(683) })).toThrow(
    expect.objectContaining({
      code: 'resource_limit',
      resource: 'origin_bytes',
      limit: 2048,
      actual: 2049
    })
  )

  for (const options of [{ origin: 'x'.repeat(2049) }, { extra: true }]) {
    expect(() => extractMessage(options as { origin: string })).toThrow()
  }

  const large = parser.parse('x'.repeat(60000))
  expect(plain.process(large).messageMarkdown).toBe(large.source.text)
  configured.dispose()
  configured.dispose()
  expect(() => configured.process(document)).toThrow(/disposed/)
  expect(plain.process(document).messageMarkdown).toBe(`<${source}>`)
  runtime.dispose()
  expect(() => plain.process(document)).toThrow(/disposed/)
  expect(() => runtime.prepare(extractMessage())).toThrow(/disposed/)
})

test('output configuration rejects accessors without evaluating them', () => {
  let reads = 0
  const options = {
    get origin() {
      reads++
      return 'https://q.example.test'
    }
  }

  expect(() => plainText(options)).toThrow(/accessors/)
  expect(() => extractMessage(options)).toThrow(/accessors/)
  expect(reads).toBe(0)
})

test('processors accept documents from other runtimes', async () => {
  using owner = await createProcessingRuntime(bytes)
  using parserRuntime = await createProcessingRuntime(bytes)
  const grammar = parserRuntime.compile(v1)
  const parser = grammar.withOutput(ast)
  using renderer = owner.prepare(plainText())
  using extractor = owner.prepare(extractMessage())
  const source = '**hello**'
  const document = parser.parse(source)

  expect(renderer.process(document)).toBe('hello')
  expect(extractor.process(document).messageMarkdown).toBe(source)
  expect(grammar.withOutput(plainText()).parse(source)).toBe('hello')

  const host = grammar.withOutput(ast.map(doc => renderer.process(doc)))
  expect(host.parse(source)).toBe('hello')
  owner.dispose()
  expect(() => renderer.process(document)).toThrow(/disposed/)
  expect(() => extractor.process(document)).toThrow(/disposed/)
  expect(() => host.parse(source)).toThrow(/disposed/)
  expect(parser.parse(source).source.text).toBe(source)
})

test('output names cannot silently lose symbol or non-enumerable keys', () => {
  const jobs = Object.defineProperty({ doc: ast }, Symbol(), {
    value: ast,
    enumerable: true
  })
  const hidden = Object.defineProperty({ doc: ast }, 'doc', {
    enumerable: false
  })

  expect(() => combine(jobs)).toThrow(TypeError)
  expect(() => combine(hidden)).toThrow(TypeError)
})
