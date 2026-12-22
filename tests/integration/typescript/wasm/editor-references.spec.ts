import { partsToProjectedText } from '@traq-flavored-markdown/editor-core'
import { definitions } from '@traq-flavored-markdown/plugin-commonmark/nodes'
import { createTraqReferences } from '@traq-flavored-markdown/profile-traq/editor'
import { ast } from '@traq-flavored-markdown/traq'
import {
  createMarkdownServices,
  preview
} from '@traq-flavored-markdown/traq/editor'
import { file } from 'bun'
import { afterAll, expect, test } from 'bun:test'

import { createRuntime, presets } from '../../../support/traq-markdown.ts'

const bytes = await file(
  new URL(import.meta.resolve('@traq-flavored-markdown/traq/parser.wasm'))
).bytes()

const runtime = await createRuntime(bytes)
const grammar = runtime.compile(presets.traq.v1)
const plain = grammar.withOutput(ast)
const syntax = grammar.withOutput(ast.withSyntax())
afterAll(() => runtime.dispose())

const user = { type: 'user', id: 'a', label: '@Alice' } as const
const authored =
  '!{ "id":"a", "raw":"@\\u0041lice", "type":"user", "extra":[{}] }'

test('the profile uses AST reference spans in the original UTF-16 source for either parser', () => {
  const channel = '!{"type":"channel","raw":"#猫","id":"b"}'
  const prefix = '😀\r\n!!'
  const source = prefix + authored + '!!\r\n\r\n' + channel

  for (const parser of [plain, syntax]) {
    const references = createTraqReferences({ parser, label: () => '@renamed' })
    const matches = [...references.codec.scan(source)]

    expect(matches).toEqual([
      {
        from: prefix.length,
        to: prefix.length + authored.length,
        reference: user
      },
      {
        from: source.length - channel.length,
        to: source.length,
        reference: { type: 'channel', id: 'b', label: '#猫' }
      }
    ])

    const first = matches[0]!
    expect(source.slice(first.from, first.to)).toBe(authored)
    expect(references.label(first.reference)).toBe('@renamed')
    expect(references.editText!(first.reference)).toBe('@Alice')
    expect(references.codec.encode(first.reference)).toBe(
      '!{"type":"user","raw":"@Alice","id":"a"}'
    )
  }
})

test('traQ references use the selected grammar and leave literal, escaped and embedded notation as text', () => {
  const references = createTraqReferences({ parser: plain })
  expect(references.label(user)).toBe('@Alice')

  for (const source of [
    '`' + authored + '`',
    '\\' + authored,
    '!{"type":"file","raw":"name","id":"f"}',
    '!{"type":"message","raw":"message","id":"m"}',
    '!{"type":"user","raw":false,"id":"a"}'
  ]) {
    expect([...references.codec.scan(source)], source).toEqual([])
  }

  const parser = runtime.compile(presets.commonmark).withOutput(ast)
  expect([...createTraqReferences({ parser }).codec.scan(authored)]).toEqual([])
})

test('plain text skips parsing and a failed reference scan is reported to the caller', () => {
  const parser = grammar.withOutput(ast)
  const { codec } = createTraqReferences({ parser })
  parser.dispose()

  expect([...codec.scan('ordinary ! text')]).toEqual([])
  expect(() => [...codec.scan(authored)]).toThrow()
  expect(() => codec.encode({ ...user, label: '\ud800' })).toThrow()
})

test('normalization restores authored labels inside code and math regardless of preview settings', () => {
  const { normalize } = createTraqReferences({
    parser: syntax,
    label: () => '@renamed'
  })
  const text = (text: string) => ({ type: 'text', text }) as const
  const reference = { type: 'reference', reference: user } as const
  const parts = [
    text('😀 '),
    reference,
    text(' `'),
    reference,
    text('` $'),
    reference,
    text('$\n\n```\n'),
    reference,
    text('\n```\n\n$$\n'),
    reference,
    text('\n$$\n'),
    reference
  ]

  const services = createMarkdownServices({
    parser: syntax,
    renderer: {
      render: () => {
        throw new Error('Unexpected preview')
      }
    },
    configure(handlers) {
      handlers.replace(definitions.InlineCode, preview.source)
    }
  })

  const analysis = services.analyze(partsToProjectedText(parts))
  expect(normalize!(parts)).toEqual([])
  expect(normalize!(parts, analysis)).toEqual(
    [3, 5, 7, 9].map(index => ({ index, text: '@Alice' }))
  )
})
