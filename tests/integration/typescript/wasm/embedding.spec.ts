import {
  ast,
  combine,
  mentionsUser,
  references
} from '@traq-flavored-markdown/traq'
import { file } from 'bun'
import { expect, test } from 'bun:test'

import {
  createProcessingRuntime,
  presets
} from '../../../support/traq-markdown.ts'

const bytes = await file(
  new URL(import.meta.resolve('@traq-flavored-markdown/traq/parser.wasm'))
).bytes()

const fixtures = JSON.parse(
  await file(
    new URL('../../../fixtures/traq/embedding.json', import.meta.url)
  ).text()
)

const userId = 'dfdff0c9-5de0-46ee-9721-2525e8bb3d44'
const groupId = 'dfabf0c9-5de0-46ee-9721-2525e8bb3d45'

const identities = {
  user: {
    a: userId,
    takashi_trap: 'dfdff0c9-5de0-46ee-9721-2525e8bb3d45',
    takashi_trape: 'dfdff0c9-5de0-46ee-9721-2525e8bb3d46',
    very_long_long_long_long_lo_name: 'dfdff0c9-5de0-46ee-9721-2525e8bb3d47'
  },
  group: {
    okあok: groupId,
    takashi_trapo: 'dfabf0c9-5de0-46ee-9721-2525e8bb3d46',
    'a"b': groupId,
    'a"}': groupId
  },
  channel: { a: 'ea452867-553b-4808-a14f-a47ee0009ee6', 64: userId }
}

test('embedding and restoration use Rust AST ranges without reparsing source text', async () => {
  using runtime = await createProcessingRuntime(bytes)
  const grammar = runtime.compile(presets.traq.v1)
  const parser = grammar.withOutput(ast)
  const extractor = runtime.createMessageExtractor({ origin: '' })
  const extract = (source: string) => extractor.extract(parser.parse(source))
  const plans = grammar.withOutput(references.embeddingPlan)
  const restoredSource = grammar.withOutput(references.unembeddedSource)

  const embed = (source: string) =>
    plans
      .parse(source)
      .apply(
        (kind: string, name: string) =>
          (identities as Record<string, Record<string, string>>)[kind]?.[name]
      )

  for (const [source, expected] of fixtures) {
    expect(embed(source)).toBe(expected)
  }

  const reference = `!${JSON.stringify({ type: 'user', raw: '@a', id: userId })}`

  const preserved = [
    '~~~\n@a\n~~~',
    '> ```\n> @a\n> ```',
    '    @a',
    '[label @a](https://example.com/@a)',
    '![alt @a](https://example.com/image.png)',
    'info@trap.jp contact@midorimu.si',
    '\\@a &#64;a \\#a',
    reference,
    `\`${reference}\``
  ]

  for (const source of preserved) {
    expect(embed(source)).toBe(source)
  }

  expect(embed('info@trap.jp @a')).toBe(`info@trap.jp ${reference}`)

  expect(embed('日本語😀 **@a**')).toBe(`日本語😀 **${reference}**`)

  const escaped = embed('@a"b')
  expect(restoredSource.parse(escaped)).toBe('@a"b')

  const linkedReference = '[label ' + reference + '](https://example.com)'

  expect(
    restoredSource.parse(linkedReference),
    '[label @a](https://example.com)'
  ).toBe('[label @a](https://example.com)')

  for (const protectedSource of [
    '\x60\x60\x60\n' + reference + '\n\x60\x60\x60',
    '$$\n' + reference + '\n$$'
  ]) {
    expect(restoredSource.parse(protectedSource), protectedSource).toBe(
      protectedSource
    )
  }

  const source = `日本語😀 ${reference} \`${reference}\` !!${reference}!!`
  const combined = grammar.withOutput(
    combine({
      output: extractor,
      restored: references.unembeddedSource,
      candidates: references.embeddingPlan
    })
  )
  const { output, restored, candidates } = combined.parse(source)

  expect(candidates.candidates).toEqual([])
  expect(restored, `日本語😀 @a \`${reference}\` !!@a!!`).toBe(
    `日本語😀 @a \`${reference}\` !!@a!!`
  )

  expect(mentionsUser(output.references, userId, [])).toBe(true)

  expect(mentionsUser(extract(`\`${reference}\``).references, userId, [])).toBe(
    false
  )

  const groupReference =
    '!' + JSON.stringify({ type: 'group', raw: '@group', id: groupId })

  expect(
    mentionsUser(extract(groupReference).references, userId, [groupId])
  ).toBe(true)

  expect(mentionsUser(extract(groupReference).references, userId, [])).toBe(
    false
  )

  expect(mentionsUser(extract(reference).references, groupId, [])).toBe(false)

  expect(
    mentionsUser(extract('!{invalid:json}').references, userId, [groupId])
  ).toBe(false)

  expect(mentionsUser(extract('').references, userId, [groupId])).toBe(false)

  const first = plans.parse('@a hello')
  const second = plans.parse('@a there')
  expect(first.apply(() => userId)).toBe(reference + ' hello')
  expect(second.apply(() => userId)).toBe(reference + ' there')
})
