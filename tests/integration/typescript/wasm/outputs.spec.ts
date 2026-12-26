import {
  MarkdownError,
  ast,
  combine,
  createRuntime,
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
