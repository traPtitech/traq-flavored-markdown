import {
  MarkdownError,
  type PlainTextRendererOptions,
  ast,
  combine,
  createRuntime,
  extractMessage,
  plainText,
  references,
  v1
} from '@traq-flavored-markdown/traq/node'
import { expect, test } from 'bun:test'

function failure(run: () => unknown): unknown {
  try {
    run()
  } catch (error) {
    return error
  }

  throw new Error('Expected an exception')
}

function expectCode(run: () => unknown, code: MarkdownError['code']) {
  const error = failure(run)
  expect(error).toBeInstanceOf(MarkdownError)
  expect(error).toMatchObject({ code })
}

test('standalone outputs snapshot their settings and outlive the runtimes using them', async () => {
  const origin = 'https://q.example.test'
  const textOptions: PlainTextRendererOptions = {
    origin,
    whitespace: 'preserve'
  }
  const messageOptions = { origin }
  const text = plainText(textOptions)
  const extraction = extractMessage(messageOptions)
  const output = combine({
    text,
    length: text.map(value => value.length),
    extraction,
    nested: combine({ extraction }),
    document: ast
  })
  textOptions.whitespace = 'collapse'
  messageOptions.origin = ''

  using first = await createRuntime()
  using grammar = first.compile(v1)
  using parser = grammar.withOutput(output)
  const source = `**猫**\n\nphoto\n\n<${origin}/files/00000000-0000-0000-0000-000000000001>`
  const parsed = parser.parse(source)
  expect(parsed.text).toContain('\n')
  expect(parsed.extraction.attachments).toHaveLength(1)
  expect(parsed.nested.extraction).toBe(parsed.extraction)
  expect(parsed.length).toBe(parsed.text.length)
  first.dispose()

  using second = await createRuntime()
  using processor = second.prepare(output)
  const processed = processor.process(parsed.document)
  expect(processed).toEqual(parsed)
  expect(processed.document).toBe(parsed.document)
  expect(processed.nested.extraction).toBe(processed.extraction)
  expect(processed.extraction).not.toBe(parsed.extraction)
})

test('standalone processing settings fail at definition with the public operation', () => {
  for (const [operation, create] of [
    ['plainText', plainText],
    ['extractMessage', extractMessage]
  ] as const) {
    expect(failure(() => create({ origin: '猫'.repeat(683) }))).toMatchObject({
      operation,
      code: 'resource_limit',
      resource: 'origin_bytes',
      limit: 2048,
      actual: 2049
    })
    expect(failure(() => create({ origin: '\ud800' }))).toMatchObject({
      operation,
      code: 'invalid_utf8'
    })
    expect(failure(() => create({ extra: true } as never))).toMatchObject({
      operation,
      code: 'invalid_request'
    })
  }

  expectCode(
    () => plainText({ whitespace: 'unknown' } as never),
    'invalid_request'
  )
  expectCode(
    () => extractMessage({ whitespace: 'preserve' } as never),
    'invalid_request'
  )
})

test('combined outputs share one syntax document and one extraction per parse', async () => {
  using runtime = await createRuntime()
  using grammar = runtime.compile(v1)
  using renderer = runtime.createPlainTextRenderer({})
  using extractor = runtime.createMessageExtractor()
  using parser = grammar.withOutput(
    combine({
      text: renderer,
      extraction: extractor,
      doc: ast,
      syntax: ast.withSyntax(),
      n: ast.map(doc => doc.nodeCount),
      nested: combine({ extraction: extractor })
    })
  )

  const source = '**日**'
  const result = parser.parseInline(source)
  expect(result.text).toBe('日')
  expect(result.extraction.messageMarkdown).toBe(source)
  expect(result.nested.extraction).toBe(result.extraction)
  expect(result.n).toBe(2)
  expect(result.doc).toBe(result.syntax)
  expect(result.syntax.syntaxFor(result.doc.children[0]!)?.markers).toEqual([
    { kind: 'open', spans: [{ start: 0, end: 2 }] },
    { kind: 'close', spans: [{ start: 5, end: 7 }] }
  ])

  const next = parser.parse('[ref]: https://example.com')
  expect(next.syntax.detachedMarkers[0]?.kind).toBe('definition')
  expect(next.extraction).not.toBe(result.extraction)
})

test('one output plan runs independently on source and existing documents', async () => {
  using runtime = await createRuntime()
  using grammar = runtime.compile(v1)
  using renderer = runtime.createPlainTextRenderer()
  using extractor = runtime.createMessageExtractor()
  let calls = 0
  const text = renderer.map(value => {
    calls++
    return value
  })
  const output = combine({
    document: ast,
    syntax: ast.withSyntax(),
    text,
    extraction: extractor,
    nested: combine({ text, extraction: extractor }),
    plan: references.embeddingPlan
  })

  using parser = grammar.withOutput(output)
  using processor = runtime.prepare(output)
  const source = '**猫** @alice'
  const parsed = parser.parse(source)
  grammar.dispose()
  renderer.dispose()
  extractor.dispose()

  const result = processor.process(parsed.document)
  expect(result.document).toBe(parsed.document)
  expect(result.syntax).toBe(parsed.syntax)
  expect(result.text).toBe(parsed.text)
  expect(result.nested.text).toBe(result.text)
  expect(result.extraction).toEqual(parsed.extraction)
  expect(result.nested.extraction).toBe(result.extraction)
  expect(result.extraction).not.toBe(parsed.extraction)
  expect(processor.process(parsed.document).extraction).not.toBe(
    result.extraction
  )
  expect(calls).toBe(3)

  runtime.dispose()
  expect(result.plan.apply(() => undefined)).toBe(source)
  expect(result.document.source.text).toBe(source)
  expect(result.extraction.messageMarkdown).toBe(source)
})

test('missing syntax fails before any transform and leaves the processor reusable', async () => {
  using runtime = await createRuntime()
  using grammar = runtime.compile(v1)
  using plain = grammar.withOutput(ast)
  using captured = grammar.withOutput(ast.withSyntax())
  using renderer = runtime.createPlainTextRenderer()
  const calls: string[] = []

  using processor = runtime.prepare(
    combine({
      text: renderer.map(value => calls.push(value)),
      document: ast.withSyntax()
    })
  )

  expect(failure(() => processor.process(plain.parse('plain')))).toMatchObject({
    code: 'missing_syntax',
    operation: 'process'
  })
  expect(calls).toEqual([])

  const document = captured.parse('**captured**')
  expect(processor.process(document).document).toBe(document)
  expect(calls).toEqual(['captured'])
})

test('processor transforms can reenter, fail and dispose without affecting sibling plans', async () => {
  using runtime = await createRuntime()
  using grammar = runtime.compile(v1)
  using reader = grammar.withOutput(ast)
  using renderer = runtime.createPlainTextRenderer()
  const bad = reader.parse('bad')
  const outer = reader.parse('**outer**')
  const inner = reader.parse('inner')
  const problem = new MarkdownError(
    { code: 'invalid_request', message: 'mapping failed' },
    'application'
  )
  const calls: string[] = []
  const mapped = renderer.map((value): string => {
    if (value === 'bad') throw problem
    if (value === 'inner') return value

    const nested = processor.process(inner)
    processor.dispose()
    return value + '/' + nested
  })

  using processor = runtime.prepare(
    mapped.map(value => {
      calls.push(value)
      return value
    })
  )
  using sibling = runtime.prepare(renderer)
  using host = runtime.prepare(ast)

  expect(failure(() => processor.process(bad))).toBe(problem)
  expect(calls).toEqual([])
  expect(processor.process(outer)).toBe('outer/inner')
  expect(calls).toEqual(['inner', 'outer/inner'])
  expectCode(() => processor.process(outer), 'disposed')
  expect(sibling.process(inner)).toBe('inner')
  expect(host.process(outer)).toBe(outer)

  runtime.dispose()
  expectCode(() => host.process(outer), 'disposed')
  expectCode(() => sibling.process(inner), 'disposed')
  expectCode(() => runtime.prepare(ast), 'disposed')
})

test('nested maps evaluate once, preserve the thrown value and stop the batch', async () => {
  using runtime = await createRuntime()
  using grammar = runtime.compile(v1)
  const calls: string[] = []
  const problem = new MarkdownError(
    { code: 'invalid_request', message: 'mapping failed' },
    'application'
  )
  const shared = ast.map(doc => {
    calls.push(doc.source.text)
    return doc.source.text
  })
  const pair = combine({ left: shared, right: shared }).map(
    ({ left, right }) => {
      if (left === 'bad') throw problem
      return left + right
    }
  )

  using parser = grammar.withOutput(
    combine({ pair, later: shared.map(value => calls.push('later ' + value)) })
  )

  expect(failure(() => parser.parse('bad'))).toBe(problem)
  expect(calls).toEqual(['bad'])
  expect(parser.parse('ok').pair).toBe('okok')
  expect(calls).toEqual(['bad', 'ok', 'later ok'])
})

test('a dynamic transform cannot defer work into a promise', async () => {
  using runtime = await createRuntime()
  using grammar = runtime.compile(v1)
  const dynamic = (text: string): unknown =>
    text === 'later' ? Promise.resolve(text) : text
  using parser = grammar.withOutput(ast.map(doc => dynamic(doc.source.text)))

  expect(() => parser.parse('later')).toThrow(/synchronous/)
  expect(parser.parse('now')).toBe('now')
})

test('the preparation limit counts distinct settings within one plan', async () => {
  using runtime = await createRuntime()
  using grammar = runtime.compile(v1)
  const outputs = Array.from({ length: 256 }, (_, i) =>
    runtime.createPlainTextRenderer({ origin: `https://${i}.example` })
  )
  const jobs = Object.fromEntries(outputs.map((output, i) => [i, output]))
  const repeated = runtime.createPlainTextRenderer({
    origin: 'https://0.example'
  })
  using parser = grammar.withOutput(combine({ ...jobs, repeated }))

  const extra = runtime.createMessageExtractor()
  const error = failure(() => grammar.withOutput(combine({ ...jobs, extra })))
  expect(error).toMatchObject({
    code: 'resource_limit',
    resource: 'projection_jobs',
    limit: 256,
    actual: 257,
    operation: 'withOutput',
    path: '$.jobs[256]'
  })
  expect(
    failure(() => runtime.prepare(combine({ ...jobs, extra })))
  ).toMatchObject({
    code: 'resource_limit',
    resource: 'projection_jobs',
    limit: 256,
    actual: 257,
    operation: 'prepare',
    path: '$.jobs[256]'
  })
  expect(parser.parse('**ok**').repeated).toBe('ok')
})

test('a map can reenter its grammar and close its parser while later maps finish', async () => {
  using runtime = await createRuntime()
  using grammar = runtime.compile(v1)
  using renderer = runtime.createPlainTextRenderer()
  using sibling = grammar.withOutput(renderer)
  const output = renderer
    .map((text): string => {
      const nested = sibling.parseInline('**inner**')
      parser.dispose()
      return text + '/' + nested
    })
    .map(text => text.toUpperCase())

  using parser = grammar.withOutput(output)
  expect(parser.parse('outer')).toBe('OUTER/INNER')
  expectCode(() => parser.parse('closed'), 'disposed')
  expect(sibling.parse('still open')).toBe('still open')
})

test('runtime ownership is checked at preparation and disposal leaves results usable', async () => {
  using runtime = await createRuntime()
  using other = await createRuntime()
  using foreign = other.createPlainTextRenderer()
  using grammar = runtime.compile(v1)
  expectCode(
    () => grammar.withOutput(combine({ ast, foreign })),
    'invalid_request'
  )
  expect(
    failure(() => runtime.prepare(combine({ ast, foreign })))
  ).toMatchObject({
    code: 'invalid_request',
    operation: 'prepare'
  })

  using parser = grammar.withOutput(ast.withSyntax())
  const result = parser.parseInline('**saved**')
  grammar.dispose()
  expectCode(() => parser.parse('closed'), 'disposed')
  expectCode(() => grammar.withOutput(ast), 'disposed')

  using next = runtime.compile(v1)
  using child = next.withOutput(ast)
  runtime.dispose()
  expectCode(() => child.parse('closed'), 'disposed')
  expectCode(() => next.withOutput(ast), 'disposed')
  expect(result.source.text).toBe('**saved**')
  expect(result.syntaxFor(result.children[0]!)?.markers).toHaveLength(2)
})

test('evicted plans restore their settings after the original renderer is disposed', async () => {
  using runtime = await createRuntime()
  using grammar = runtime.compile(v1)
  using renderer = runtime.createPlainTextRenderer({ whitespace: 'preserve' })
  using parser = grammar.withOutput(renderer)
  renderer.dispose()
  expect(parser.parse('a\n\nb')).toContain('\n')

  // Keep the next 32 plans alive to evict the first from the native cache.
  const siblings = Array.from({ length: 32 }, () =>
    grammar.withOutput(runtime.createPlainTextRenderer())
  )

  expect(siblings[0]!.parse('a\n\nb')).toBe('a b')
  expect(parser.parse('c\n\nd')).toContain('\n')
  expect(parser.parseInline('**after**')).toBe('after')
})
