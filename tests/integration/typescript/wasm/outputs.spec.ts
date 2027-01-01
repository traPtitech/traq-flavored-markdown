import { runInNewContext } from 'node:vm'

import { createDocumentSchema } from '@traq-flavored-markdown/core'
import { createSyntaxProvider } from '@traq-flavored-markdown/core/spi'
import { schema } from '@traq-flavored-markdown/profile-traq/nodes'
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

import { expectCode, thrown } from './markdown-error.ts'

test('deep output plans preserve evaluation order and shared slots', async () => {
  using runtime = await createRuntime()
  using grammar = runtime.compile(v1)
  let calls = 0
  let output = ast.map(() => ++calls)

  for (let i = 0; i < 10000; i++) {
    output = output.map(value => value + 1)
  }

  using parser = grammar.withOutput(combine({ a: output, b: output }))
  expect(parser.parse('text')).toEqual({ a: 10001, b: 10001 })
  expect(calls).toBe(1)

  using processor = runtime.prepare(combine({ a: output, b: output }))
  using read = grammar.withOutput(ast)
  expect(processor.process(read.parse('text'))).toEqual({ a: 10002, b: 10002 })
  expect(calls).toBe(2)
})

test('shared values survive both branches and later native outputs', async () => {
  using runtime = await createRuntime()
  using grammar = runtime.compile(v1)
  const events: string[] = []
  const shared = ast.map(doc => {
    events.push('shared')
    return doc.source.text
  })

  const first = shared.map(value => {
    events.push('first')
    return value.length
  })

  const second = shared.map(value => {
    events.push('second')
    return value.toUpperCase()
  })

  using parser = grammar.withOutput(
    combine({
      left: combine({ first, second }),
      right: shared,
      text: plainText()
    })
  )
  expect(parser.parse('**abc**')).toEqual({
    left: { first: 7, second: '**ABC**' },
    right: '**abc**',
    text: 'abc'
  })
  expect(events).toEqual(['shared', 'first', 'second'])
})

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
  expect(Object.isFrozen(parsed.extraction)).toBe(true)
  expect(Object.isFrozen(parsed.extraction.references)).toBe(true)
  expect(() => {
    // @ts-expect-error Shared extraction results are read-only.
    parsed.extraction.references.mentions.push('modified')
  }).toThrow(TypeError)
  expect(parsed.nested.extraction.references.mentions).toEqual([])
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
    expect(thrown(() => create({ origin: '猫'.repeat(683) }))).toMatchObject({
      operation,
      code: 'resource_limit',
      resource: 'origin_bytes',
      limit: 2048,
      actual: 2049
    })
    expect(thrown(() => create({ origin: '\ud800' }))).toMatchObject({
      operation,
      code: 'invalid_utf8'
    })
    expect(thrown(() => create({ extra: true } as never))).toMatchObject({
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
  const textOutput = plainText({})
  const extraction = extractMessage()
  using parser = grammar.withOutput(
    combine({
      text: textOutput,
      extraction: extraction,
      doc: ast,
      syntax: ast.withSyntax(),
      n: ast.map(doc => doc.nodeCount),
      nested: combine({ extraction: extraction })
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
  const textOutput = plainText()
  const extraction = extractMessage()
  let calls = 0
  const text = textOutput.map(value => {
    calls++
    return value
  })
  const output = combine({
    document: ast,
    syntax: ast.withSyntax(),
    text,
    extraction: extraction,
    nested: combine({ text, extraction: extraction }),
    plan: references.embeddingPlan
  })

  using parser = grammar.withOutput(output)
  using processor = runtime.prepare(output)
  const source = '**猫** @alice'
  const parsed = parser.parse(source)
  grammar.dispose()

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
  const textOutput = plainText()
  const calls: string[] = []

  using processor = runtime.prepare(
    combine({
      text: textOutput.map(value => calls.push(value)),
      document: ast.withSyntax()
    })
  )

  expect(thrown(() => processor.process(plain.parse('plain')))).toMatchObject({
    code: 'missing_syntax',
    operation: 'process'
  })
  expect(calls).toEqual([])

  const document = captured.parse('**captured**')
  expect(processor.process(document).document).toBe(document)
  expect(calls).toEqual(['captured'])
})

test('syntax outputs require SDK records and preserve them across schema views and runtimes', async () => {
  using first = await createRuntime()
  using grammar = first.compile(v1)
  using parser = grammar.withOutput(ast.withSyntax())
  const document = parser.parseInline('**captured**')
  first.dispose()

  using second = await createRuntime()
  using tree = second.prepare(ast)
  const calls: string[] = []
  using syntax = second.prepare(
    ast.withSyntax().map(value => {
      calls.push(value.source.text)
      return value
    })
  )

  const custom = createSyntaxProvider<string, string>().create(
    {
      input: { source: document.source.text, children: document.children },
      schema
    },
    (source, count) => ({
      nodes: Array<string>(count).fill(source.text),
      detached: ['definition']
    })
  )
  const alternate = createDocumentSchema().withUnknownNodes()
  expect(tree.process(custom)).toBe(custom)

  for (const input of [custom, custom.withSchema(alternate)]) {
    expect(thrown(() => syntax.process(input))).toMatchObject({
      code: 'invalid_document',
      operation: 'process'
    })
  }

  expect(calls).toEqual([])
  expect(syntax.process(document)).toBe(document)
  const view = syntax.process(document.withSchema(alternate))
  const node = document.nodeAt(0)
  expect(view.syntaxFor(node)).toBe(document.syntaxFor(node))
  expect(view.detachedMarkers).toBe(document.detachedMarkers)
  expect(calls).toEqual(['**captured**', '**captured**'])
})

test('processor transforms can reenter, fail and dispose without affecting sibling plans', async () => {
  using runtime = await createRuntime()
  using grammar = runtime.compile(v1)
  using reader = grammar.withOutput(ast)
  const textOutput = plainText()
  const bad = reader.parse('bad')
  const outer = reader.parse('**outer**')
  const inner = reader.parse('inner')
  const problem = new MarkdownError(
    { code: 'invalid_request', message: 'mapping failed' },
    'application'
  )
  const calls: string[] = []
  const mapped = textOutput.map((value): string => {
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
  using sibling = runtime.prepare(textOutput)
  using host = runtime.prepare(ast)

  expect(thrown(() => processor.process(bad))).toBe(problem)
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

  expect(thrown(() => parser.parse('bad'))).toBe(problem)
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

test('a rejected transform from another realm only raises the synchronous error', async () => {
  using runtime = await createRuntime()
  using grammar = runtime.compile(v1)
  const foreign = runInNewContext(
    'Promise.withResolvers()'
  ) as PromiseWithResolvers<void>
  expect(foreign.promise).not.toBeInstanceOf(Promise)
  using parser = grammar.withOutput(ast.map((): unknown => foreign.promise))

  expect(() => parser.parse('example')).toThrow(/synchronous/)
  foreign.reject(new Error('foreign'))
  await new Promise<void>(resolve => setImmediate(resolve))
})

test('rejecting a custom thenable leaves its then method untouched', async () => {
  using runtime = await createRuntime()
  using grammar = runtime.compile(v1)
  let called = false
  const thenable: unknown = {
    then() {
      called = true
    }
  }
  using parser = grammar.withOutput(ast.map(() => thenable))

  expect(() => parser.parse('example')).toThrow(/synchronous/)
  await Promise.resolve()
  expect(called).toBe(false)
})

test('the preparation limit counts distinct settings within one plan', async () => {
  using runtime = await createRuntime()
  using grammar = runtime.compile(v1)
  const outputs = Array.from({ length: 256 }, (_, i) =>
    plainText({ origin: `https://${i}.example` })
  )
  const jobs = Object.fromEntries(outputs.map((output, i) => [i, output]))
  const repeated = plainText({
    origin: 'https://0.example'
  })
  using parser = grammar.withOutput(combine({ ...jobs, repeated }))

  const extra = extractMessage()
  const error = thrown(() => grammar.withOutput(combine({ ...jobs, extra })))
  expect(error).toMatchObject({
    code: 'resource_limit',
    resource: 'projection_jobs',
    limit: 256,
    actual: 257,
    operation: 'withOutput',
    path: '$.jobs[256]'
  })
  expect(
    thrown(() => runtime.prepare(combine({ ...jobs, extra })))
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
  const textOutput = plainText()
  using sibling = grammar.withOutput(textOutput)
  const output = textOutput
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

test('closing the runtime in a transform preserves the current evaluation', async () => {
  using runtime = await createRuntime()
  using grammar = runtime.compile(v1)
  using sibling = grammar.withOutput(ast)
  const output = plainText()
    .map(text => {
      runtime.dispose()
      return text
    })
    .map(text => text + '!')

  using parser = grammar.withOutput(output)
  expect(parser.parse('ok')).toBe('ok!')
  expectCode(() => parser.parse('again'), 'disposed')
  expectCode(() => sibling.parse('again'), 'disposed')
})

test('only prepared instances belong to their runtime and returned documents stay usable', async () => {
  const shared = plainText()
  using runtime = await createRuntime()
  using other = await createRuntime()
  using grammar = runtime.compile(v1)
  using processor = other.prepare(shared)
  using sibling = grammar.withOutput(shared)
  const document = grammar.withOutput(ast).parse('**shared**')
  expect(processor.process(document)).toBe('shared')

  other.dispose()
  expectCode(() => processor.process(document), 'disposed')
  expect(sibling.parse('**open**')).toBe('open')
  expect(runtime.prepare(shared).process(document)).toBe('shared')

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

test('evicted plans restore their own output settings', async () => {
  using runtime = await createRuntime()
  using grammar = runtime.compile(v1)
  const textOutput = plainText({ whitespace: 'preserve' })
  using parser = grammar.withOutput(textOutput)
  expect(parser.parse('a\n\nb')).toContain('\n')

  // Keep the next 32 plans alive to evict the first from the native cache.
  const siblings = Array.from({ length: 32 }, () =>
    grammar.withOutput(plainText())
  )

  expect(siblings[0]!.parse('a\n\nb')).toBe('a b')
  expect(parser.parse('c\n\nd')).toContain('\n')
  expect(parser.parseInline('**after**')).toBe('after')
})
