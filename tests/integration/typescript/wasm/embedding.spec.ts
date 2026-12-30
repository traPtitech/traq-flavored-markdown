import {
  type ReferenceKind,
  ast,
  combine,
  extractMessage,
  mentionsUser,
  plainText,
  references,
  v1
} from '@traq-flavored-markdown/traq'
import { file } from 'bun'
import { expect, test } from 'bun:test'

import fixtures from '../../../fixtures/traq/embedding.json' with { type: 'json' }
import referenceIds from '../../../fixtures/traq/reference-ids.json' with { type: 'json' }
import { createProcessingRuntime } from '../../../support/traq-markdown.ts'

const bytes = await file(
  new URL(import.meta.resolve('@traq-flavored-markdown/traq/parser.wasm'))
).bytes()

const userId = fixtures.identities.user.a
const groupId = fixtures.identities.group.okあok
const identities: Record<
  ReferenceKind,
  Record<string, string>
> = fixtures.identities

function resolve(kind: ReferenceKind, name: string) {
  const ids = identities[kind]
  return Object.hasOwn(ids, name) ? ids[name] : undefined
}

test('mentions compare UUID identities in both directions', () => {
  expect(referenceIds.length).toBeGreaterThan(0)

  for (const { id, canonical } of referenceIds) {
    const other = canonical ?? id

    for (const [stored, query] of [
      [id, other],
      [other, id]
    ] as const) {
      const refs = { mentions: [stored], groupMentions: [stored] }
      expect(mentionsUser(refs, query, []), id).toBe(canonical !== null)
      expect(mentionsUser(refs, '', ['invalid', query]), id).toBe(
        canonical !== null
      )
    }
  }
})

test('reference embedding matches the shared traQ v1 fixtures', async () => {
  using runtime = await createProcessingRuntime(bytes)
  const grammar = runtime.compile(v1)
  const parser = grammar.withOutput(references.embeddingPlan)
  const readBack = grammar.withOutput(
    combine({
      restored: references.unembeddedSource,
      preview: plainText(),
      message: extractMessage()
    })
  )

  expect(fixtures.cases.length).toBeGreaterThan(0)

  for (const { source, expected } of fixtures.cases) {
    const embedded = parser.parse(source).apply(resolve)
    expect(embedded, source).toBe(expected)
    const { restored, preview, message } = readBack.parse(embedded)
    expect(restored, source).toBe(source)

    if (source.startsWith('!!') && source.endsWith('!!')) {
      expect(preview, source).toBe(readBack.parse(source).preview)
      expect(message.references.embeddings, source).toHaveLength(1)
    }
  }
})

test('large embedding plans share prefix data and recover from the reply limit', async () => {
  using runtime = await createProcessingRuntime(bytes)
  using grammar = runtime.compile(v1)
  using plans = grammar.withOutput(references.embeddingPlan)
  const mention = '@' + 'A'.repeat(32) + ' '

  expect(() => plans.parseInline('@a '.repeat(12000))).toThrow(/output_bytes/)

  const plan = plans.parseInline(mention.repeat(640))
  expect(plan.candidates).toHaveLength(640 * (32 + 30))

  let calls = 0
  plan.apply(() => {
    calls++
    return userId
  })

  expect(calls).toBe(640)

  const greek = plans.parseInline('＠ΟΣΑ').candidates
  expect(greek.map(({ raw, name }) => [raw, name])).toEqual([
    ['＠ΟΣΑ', 'οσα'],
    ['＠ΟΣ', 'ος'],
    ['＠Ο', 'ο']
  ])
})

test('embedding and restoration use Rust AST ranges without reparsing source text', async () => {
  using runtime = await createProcessingRuntime(bytes)
  const grammar = runtime.compile(v1)
  const parser = grammar.withOutput(ast)
  const extractor = extractMessage()
  using processor = runtime.prepare(extractor)
  const extract = (source: string) => processor.process(parser.parse(source))
  const plans = grammar.withOutput(references.embeddingPlan)
  const restoredSource = grammar.withOutput(references.unembeddedSource)

  const embed = (source: string) => plans.parse(source).apply(resolve)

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

  expect(plans.parse('&#64;a').candidates).toEqual([])

  const escaped = plans
    .parse('@a"b')
    .apply((kind, name) =>
      kind === 'group' && name === 'a"b' ? groupId : undefined
    )
  expect(escaped).toContain(groupId)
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

  const authoredId = `urn:uuid:${userId.toUpperCase()}`
  const embedded = plans.parse('@a').apply(() => authoredId)
  const refs = extract(embedded).references
  expect(refs.embeddings[0]?.id).toBe(authoredId)
  expect(refs.mentions).toEqual([userId])
  expect(mentionsUser(refs, authoredId, [])).toBe(true)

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
