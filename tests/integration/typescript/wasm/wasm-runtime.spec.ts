import { schema as commonmark } from '@traq-flavored-markdown/plugin-commonmark/nodes'
import { syntax } from '@traq-flavored-markdown/plugin-commonmark/syntax'
import { names } from '@traq-flavored-markdown/profile-traq/nodes'
import { Grammar } from '@traq-flavored-markdown/sdk'
import {
  createAst,
  createRuntime as createRuntimeWithSchema
} from '@traq-flavored-markdown/sdk/spi'
import {
  type Document,
  type Parser,
  ast
} from '@traq-flavored-markdown/traq/node'
import { file } from 'bun'
import { expect, test } from 'bun:test'

import { createRuntime, isKnownNode } from '../../../support/traq-markdown.ts'
import { wasmMetadata as artifact, wasmBytes as bytes } from './artifact.ts'
import { presets } from './presets.ts'
import { snapshot } from './snapshot.ts'

const captureError = (run: () => unknown) => {
  try {
    run()
  } catch (error) {
    return error
  }
}

test('the SDK validates the packaged Wasm output with the application schema', async () => {
  const runtime = await createRuntimeWithSchema(bytes, commonmark)

  try {
    const commonAst = createAst(commonmark)
    const common = runtime
      .compile(Grammar.of('commonmark', syntax.core))
      .withOutput(commonAst)
    const traq = runtime.compile(presets.traq.v1).withOutput(commonAst)

    expect(common.parseInline(':stamp:').children[0]?.kind).toBe(names.Text)
    expect(captureError(() => traq.parseInline(':stamp:'))).toMatchObject({
      code: 'transport_error',
      operation: 'parseInline',
      cause: {
        operation: 'parse',
        cause: { message: expect.stringMatching(/unknown/i) }
      }
    })
  } finally {
    runtime.dispose()
  }
})

test('failed requests do not poison later calls; resources remain bounded', async () => {
  const runtime = await createRuntime(bytes)
  const core = runtime.compile(presets.traq.v1).withOutput(ast)

  for (const [source, code] of [
    ['\ud800', 'invalid_utf8'],
    ['x'.repeat(65537), 'resource_limit']
  ] as const) {
    const error = captureError(() => core.parse(source))

    if (code === 'invalid_utf8') {
      expect(error).toMatchObject({ code })
    } else {
      expect(error).toMatchObject({
        code: 'resource_limit',
        resource: 'source_bytes',
        limit: 65536,
        operation: 'parse'
      })
    }
  }

  // @ts-expect-error This verifies the runtime boundary for non-string input.
  expect(captureError(() => core.parse(2))).toMatchObject({
    code: 'invalid_request'
  })

  expect(core.parseInline('**x**').children[0]?.kind).toBe(names.Strong)
  expect(core.parse('\ufefftext🦀').source.text).toBe('\ufefftext🦀')

  const hostile = [
    '['.repeat(5000),
    '> '.repeat(300),
    '!{'.repeat(15000),
    '*'.repeat(50000),
    ':'.repeat(50000),
    ('[a]: "' + 'x'.repeat(200) + '\n').repeat(200),
    '\t'.repeat(65536),
    '\0'.repeat(65536),
    ('> '.repeat(30) + '\0'.repeat(400) + '\r\n').repeat(128),
    '> '.repeat(60) + '\t'.repeat(60000),
    '- > '.repeat(30) + '\t'.repeat(60000)
  ]

  const nestingError = captureError(() =>
    core.parse('!!'.repeat(100) + 'deep' + '!!'.repeat(100))
  )

  expect(nestingError).toMatchObject({
    code: 'resource_limit',
    resource: 'nesting',
    operation: 'parse'
  })

  for (const source of hostile) {
    try {
      expect(core.parse(source).source.text).toBe(source)
    } catch (e) {
      expect(e).toBeInstanceOf(Error)

      expect((e as { cause: { code: string } }).cause.code).toBe(
        'resource_limit'
      )
    }

    const document = core.parse('after') as unknown as {
      children: [{ children: [{ data: { value: string } }] }]
    }

    expect(document.children[0].children[0].data.value).toBe('after')
  }

  const columns = 7500

  const large = core.parse(
    '|'.repeat(columns + 1) +
      '\n' +
      '|-'.repeat(columns) +
      '|\n' +
      '|'.repeat(columns + 1)
  )

  expect(large.nodeCount).toBeGreaterThan(columns)
  expect(core.parse('after').source.text).toBe('after')
})

test('artifact pairing, preset selection, disposal and isolated results', async () => {
  for (const bad of [
    new Uint8Array([1, 2, 3]),
    new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0])
  ]) {
    await expect(
      (async () => {
        const r = await createRuntime(bad)

        try {
          r.compile(presets.traq.v1)
        } finally {
          r.dispose()
        }
      })()
    ).rejects.toThrow()
  }

  const runtime = await createRuntime(bytes)
  // @ts-expect-error Exercise the runtime boundary for an unknown JavaScript preset.
  expect(() => runtime.compile('traq.invalid')).toThrow(/invalid|expected/i)
  const traq = runtime.compile(presets.traq.v1).withOutput(ast)
  const common = runtime.compile(presets.commonmark).withOutput(ast)
  let replacement: Parser<Document>

  try {
    const first = traq.parseInline(':stamp:')
    const stamp = first.children[0]
    if (!stamp) throw new Error('Expected a stamp node')

    expect(stamp.kind).toBe(names.Stamp)
    expect(isKnownNode(stamp)).toBeTruthy()

    expect(
      isKnownNode({
        ...stamp,
        kind: 'future::Node'
      })
    ).toBeFalsy()

    expect(common.parseInline(':stamp:').children[0]?.kind).toBe(names.Text)

    traq.parse('another')
    expect(first.source.text).toBe(':stamp:')
    traq.dispose()
    traq.dispose()
    expect(() => traq.parse('closed')).toThrow(/disposed/)
    expect(common.parse('still open').source.text).toBe('still open')
    replacement = runtime.compile(presets.traq.v1).withOutput(ast)

    expect(replacement.parseInline(':stamp:').children[0]?.kind).toBe(
      names.Stamp
    )
  } finally {
    traq.dispose()
    runtime.dispose()
    expect(() => common.parse('closed')).toThrow(/disposed/)
    expect(() => replacement.parse('closed')).toThrow(/disposed/)
    expect(() => runtime.compile(presets.commonmark).withOutput(ast)).toThrow(
      /disposed/
    )
    runtime.dispose()
  }
})

async function rawParser() {
  const { instance } = await WebAssembly.instantiate(bytes, {})

  const wasm = instance.exports as unknown as {
      configure_grammar: () => number
      input_ptr: (length: number) => number
      memory: WebAssembly.Memory
      output_ptr: () => number
      parse: (mode: number) => number
      parse_with_syntax: (mode: number) => number
      project_document: (mode: number) => number
      prepare_parser: (id: number) => number
      parse_prepared: (id: number, mode: number) => number
      drop_parser: (id: number) => number
    },
    encoder = new TextEncoder(),
    decoder = new TextDecoder()

  const call = (
    operation:
      | 'configure'
      | 'parse'
      | 'parse_with_syntax'
      | 'project_document'
      | 'prepare_parser'
      | 'parse_prepared'
      | 'drop_parser',
    input: string | Uint8Array,
    argument = 0,
    mode = 0
  ) => {
    const encoded = typeof input === 'string' ? encoder.encode(input) : input
    const pointer = wasm.input_ptr(encoded.length)
    new Uint8Array(wasm.memory.buffer, pointer, encoded.length).set(encoded)

    const length =
      operation === 'configure'
        ? wasm.configure_grammar()
        : operation === 'parse_prepared'
          ? wasm.parse_prepared(argument, mode)
          : wasm[operation](argument)

    const bytes = new Uint8Array(wasm.memory.buffer, wasm.output_ptr(), length)
    if (['TFMB', 'TFMR'].includes(decoder.decode(bytes.subarray(0, 4)))) {
      return { binary: bytes.slice() }
    }
    return JSON.parse(decoder.decode(bytes))
  }

  return { call, memory: wasm.memory }
}

test('raw ABI validates UTF-8, grammar recipes and mode and bounds linear memory', async () => {
  const { call, memory } = await rawParser()
  const encoder = new TextEncoder()

  expect(call('configure', 'traq.bad').error).toBeTruthy()
  expect(
    call('configure', JSON.stringify(presets.traq.v1.configuration())).ok
      .contractId
  ).toBe(artifact.contractId)

  expect(call('parse', new Uint8Array([255])).error).toMatchObject({
    code: 'invalid_utf8'
  })

  expect(call('parse', 'x', 99).error).toBeTruthy()
  expect(call('parse', 'ok').binary.slice(0, 4)).toEqual(encoder.encode('TFMB'))
  const pages = memory.buffer.byteLength / 65536
  expect(memory.grow(512 - pages)).toBe(pages)
  expect(() => memory.grow(1)).toThrow(RangeError)
})

test('syntax and native outputs use the same text in both parse modes', async () => {
  const { call } = await rawParser()
  const decoder = new TextDecoder('utf-8', { fatal: true })
  const source = '**猫** :stamp:'
  const jobs = [{ kind: 'unembedReferences' }]
  call('configure', JSON.stringify(presets.traq.v1.configuration()))

  const project = (ast: boolean, mode: number) =>
    call(
      'project_document',
      JSON.stringify({ source, ast, syntax: true, jobs }),
      mode
    )

  const sections = (frame: Uint8Array) => {
    const header = new DataView(frame.buffer, frame.byteOffset, frame.length)
    expect(decoder.decode(frame.subarray(0, 4))).toBe('TFMR')
    const documentEnd = 16 + header.getUint32(4, true)
    const syntaxEnd = documentEnd + header.getUint32(8, true)
    expect(syntaxEnd + header.getUint32(12, true)).toBe(frame.length)
    expect(decoder.decode(frame.subarray(16, 20))).toBe('TFMB')

    return {
      syntax: frame.subarray(documentEnd, syntaxEnd),
      results: decoder.decode(frame.subarray(syntaxEnd))
    }
  }

  expect(project(false, 0).error.path).toBe('$.syntax')

  for (const mode of [0, 1]) {
    const direct = sections(call('parse_with_syntax', source, mode).binary)
    const mixed = sections(project(true, mode).binary)

    expect(direct.results).toBe('')
    expect(direct.syntax.length).toBeGreaterThan(0)
    expect(mixed.syntax).toEqual(direct.syntax)
    expect(JSON.parse(mixed.results)).toEqual([source])
  }
})

test('one grammar runs independent prepared outputs against raw Markdown', async () => {
  const { call } = await rawParser()
  const grammar = JSON.stringify(presets.traq.v1.configuration())
  const text = { ast: false, jobs: [{ kind: 'plainText', options: {} }] }
  const mixed = { ...text, ast: true, syntax: true }
  const prepare = (id: number, options: unknown) =>
    call('prepare_parser', JSON.stringify(options), id)
  const parse = (id: number, source: string, mode = 0) =>
    call('parse_prepared', source, id, mode)

  expect(prepare(1, text).error.code).toBe('not_configured')
  call('configure', grammar)
  expect(prepare(0, text).error.code).toBe('invalid_request')
  expect(prepare(1, text).ok.contractId).toBe(artifact.contractId)
  expect(prepare(2, mixed).ok.contractId).toBe(artifact.contractId)
  expect(prepare(2, { ...text, syntax: true }).error.path).toBe('$.syntax')
  expect(parse(2, 'bad mode', 2).error.code).toBe('invalid_mode')

  for (const source of ['**猫**', '# hello', 'a\0b']) {
    for (const mode of [0, 1]) {
      for (const [id, options] of [
        [2, mixed],
        [1, text]
      ] as const) {
        const expected = call(
          'project_document',
          JSON.stringify({ source, ...options }),
          mode
        )
        expect(expected.binary).toBeInstanceOf(Uint8Array)
        expect(parse(id, source, mode).binary).toEqual(expected.binary)
      }
    }
  }

  for (let i = 0; i < 2; i++) {
    expect(call('drop_parser', '', 1).ok.contractId).toBe(artifact.contractId)
  }

  expect(parse(1, 'dropped').error.code).toBe('not_configured')
  expect(call('configure', '{}').error).toBeDefined()
  expect(parse(2, 'still valid').binary).toBeInstanceOf(Uint8Array)
  call('configure', grammar)
  expect(parse(2, 'reconfigured').error.code).toBe('not_configured')
})

test('evicted plans can be restored without displacing a recently used parser', async () => {
  const { call } = await rawParser()
  call('configure', JSON.stringify(presets.traq.v1.configuration()))
  const options = JSON.stringify({
    ast: false,
    jobs: [{ kind: 'unembedReferences' }]
  })
  const prepare = (id: number) => {
    expect(call('prepare_parser', options, id).ok.contractId).toBe(
      artifact.contractId
    )
  }
  const parse = (id: number) => call('parse_prepared', 'example', id)

  prepare(1)
  const first = parse(1).binary
  expect(first).toBeInstanceOf(Uint8Array)

  for (let id = 2; id <= 40; id++) {
    prepare(id)
    expect(parse(1).binary).toEqual(first)
  }

  expect(parse(2).error.code).toBe('not_configured')
  prepare(2)
  expect(parse(2).binary).toEqual(first)
  expect(parse(1).binary).toEqual(first)
})

test('Go and TypeScript fixtures retain the Rust AST for blocks and inlines', async () => {
  const runtime = await createRuntime(bytes)
  const parser = runtime.compile(presets.traq.v1).withOutput(ast)

  const commonmark = JSON.parse(
    await file(
      new URL('../../../fixtures/commonmark-0.31.2.json', import.meta.url)
    ).text()
  ) as Array<{ example: number; markdown: string }>

  try {
    for (const fixtureName of ['traq-v1-commonmark', 'traq-v1-extensions']) {
      const cases = JSON.parse(
        await file(
          new URL(
            '../../../fixtures/traq/' + fixtureName + '.json',
            import.meta.url
          )
        ).text()
      )

      for (const fixture of cases as Array<{
        example: number
        expected: { block: unknown; inline: unknown }
        source?: string
      }>) {
        for (const [mode, method] of [
          ['block', 'parse'],
          ['inline', 'parseInline']
        ] as const) {
          const expected = fixture.expected[mode as 'block' | 'inline']

          const source =
            fixture.source ??
            commonmark.find(c => c.example === fixture.example)!.markdown

          if ('Ok' in (expected as object)) {
            const parsed =
              method === 'parse'
                ? parser.parse(source)
                : parser.parseInline(source)

            expect(snapshot(parsed) as unknown).toEqual(
              (expected as { Ok: unknown }).Ok
            )
          } else {
            const error = captureError(() =>
              method === 'parse'
                ? parser.parse(source)
                : parser.parseInline(source)
            )

            expect((error as { cause?: unknown })?.cause).toMatchObject(
              (expected as { Err: object }).Err
            )
          }
        }
      }
    }
  } finally {
    runtime.dispose()
  }
})

test('Wasm input views respect their byte range and are copied before async work', async () => {
  const padded = new Uint8Array(bytes.length + 2)
  padded[0] = 99
  padded.set(bytes, 1)
  padded[padded.length - 1] = 99
  const view = padded.subarray(1, padded.length - 1)
  const pending = createRuntime(view)
  view.fill(0)
  const runtime = await pending
  const parser = runtime.compile(presets.traq.v1).withOutput(ast)

  try {
    expect(parser.parse('copied').source.text).toBe('copied')
  } finally {
    runtime.dispose()
  }
})

test('a valid parser Wasm with a different protocol is rejected', async () => {
  const other = bytes.slice()
  const id = new TextEncoder().encode(artifact.protocolId)

  const indexOfBytes = (source: Uint8Array, target: Uint8Array, start = 0) => {
    for (
      let position = start;
      position <= source.length - target.length;
      position++
    ) {
      let matches = true

      for (let offset = 0; offset < target.length; offset++) {
        if (source[position + offset] !== target[offset]) {
          matches = false
          break
        }
      }

      if (matches) return position
    }

    return -1
  }

  let count = 0

  for (
    let position = indexOfBytes(other, id);
    position !== -1;
    position = indexOfBytes(other, id, position + id.length)
  ) {
    other.fill(48, position, position + id.length)
    count++
  }

  expect(count).toBeGreaterThan(0)
  await expect(createRuntime(other)).rejects.toMatchObject({
    code: 'contract_mismatch'
  })
})
