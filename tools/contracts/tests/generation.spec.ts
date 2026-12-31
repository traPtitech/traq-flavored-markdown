import { expect, test } from 'bun:test'

import {
  arrayLimits,
  contractValues
} from '../../../packages/plugins/traq/typescript/src/generated/nodes.js'
import { goNodes } from '../emitters/go/nodes.ts'
import { kotlinContracts, kotlinNodes } from '../emitters/kotlin/contracts.ts'
import { pluginSyntax } from '../emitters/syntax.ts'
import { emitTypeScriptDeclarations } from '../emitters/typescript/declarations.ts'
import { typescriptNodes } from '../emitters/typescript/nodes.ts'
import { planTypeScript } from '../emitters/typescript/plan.ts'
import type { ContractShape } from '../model/ir.ts'
import { contractModule } from '../model/module.ts'
import { nodeModule } from '../model/nodes.ts'
import { parseSyntax } from '../model/syntax.ts'
import { object, ref, schema, uint } from './fixtures.ts'
import { loadGeneratedModule, typeErrors } from './validator.ts'

test('spoiler delimiters map typed choices to the same portable variants', () => {
  const bang = { marker: '!!', variant: 'bang' }
  const other = { marker: '??', variant: 'question' }
  const syntax = (choices: unknown) =>
    pluginSyntax(
      parseSyntax(
        {
          group: 'traq',
          members: ['stamp', 'spoiler'],
          delimiters: { spoiler: choices }
        },
        'traq'
      )
    )
  const { typescript, go, kotlin } = syntax([bang, other])

  for (const source of [typescript, go, kotlin]) {
    expect(source).toContain('"traq/spoiler"')
    expect(source).toContain('"traq/stamp"')
  }

  expect(typescript).toContain(
    'defineVariant(spoilerBase, spoilerDelimiters[delimiter])'
  )
  expect(go).toContain(
    'func SyntaxSpoiler(options SpoilerOptions) syntax.Selection'
  )
  expect(kotlin).toContain('Plugin("traq/spoiler", options.delimiter?.variant)')

  expect(typescript).toContain('["!!"]: "bang"')
  expect(typescript).toContain('["??"]: "question"')
  expect(go).toContain('SpoilerBang SpoilerDelimiter = "bang"')
  expect(kotlin).toContain('QUESTION("question")')

  for (const invalid of [
    [],
    [bang, { ...other, marker: '!!' }],
    [bang, { ...other, variant: 'bang' }],
    [{ marker: '', variant: 'empty' }]
  ]) {
    expect(() => syntax(invalid)).toThrow()
  }
})

test('plugin factories keep their keys when names collide with host identifiers', async () => {
  const choices = [{ marker: '?', variant: 'question' }]
  const { typescript, kotlin } = pluginSyntax(
    parseSyntax(
      {
        group: 'when',
        members: ['class', 'syntax', 'define'],
        delimiters: { class: choices, syntax: choices, define: choices }
      },
      'when'
    )
  )

  expect(kotlin).toContain('package jp.traq.markdown.plugins.`when`')
  expect(kotlin).toContain('fun `class`(options: ClassOptions')
  expect(kotlin).toContain('Plugin("when/class",')

  const generated = await loadGeneratedModule(typescript)
  const syntax = generated.syntax as Record<
    'class' | 'syntax' | 'define',
    (options?: { delimiter: string }) => unknown
  >
  expect(syntax.class({ delimiter: '?' })).toEqual({
    plugin: 'when/class',
    variant: 'question'
  })

  expect(syntax.syntax()).toEqual({ plugin: 'when/syntax' })
  expect(syntax.define()).toEqual({ plugin: 'when/define' })
})

test('public CommonMark declarations preserve syntax order and host naming', () => {
  const { typescript, go, kotlin } = pluginSyntax(
    parseSyntax(
      {
        group: 'commonmark',
        members: ['core', 'thematic', 'html'],
        delimiters: {}
      },
      'commonmark'
    )
  )

  for (const source of [typescript, go, kotlin]) {
    expect(source.match(/commonmark\/[a-z]+/g)).toEqual([
      'commonmark/core',
      'commonmark/thematic',
      'commonmark/html'
    ])
  }

  expect(typescript).toContain('export const syntax = Object.freeze({')
  expect(typescript).toContain('thematic: definePlugin("commonmark/thematic")')
  expect(go).toContain('SyntaxHTML syntax.Plugin = "commonmark/html"')
  expect(kotlin).toContain('val THEMATIC = Plugin("commonmark/thematic")')
})

test('all SDKs expose plugin declarations without requiring node payloads', () => {
  const sources = pluginSyntax(
    parseSyntax(
      {
        group: 'extensions',
        members: ['linkify'],
        delimiters: {}
      },
      'extensions'
    )
  )

  for (const source of Object.values(sources)) {
    expect(source).toContain('"extensions/linkify"')
  }
})

test('invalid syntax contracts fail before writing generated files', () => {
  const syntax = { group: 'traq', members: ['stamp'], delimiters: {} }
  const generate = (input: unknown) => pluginSyntax(parseSyntax(input, 'traq'))

  for (const members of [
    [],
    ['core', 'core'],
    ['bad/key'],
    ['a1', 'a_1'],
    ['id', 'i_d']
  ]) {
    expect(() => generate({ ...syntax, members })).toThrow()
  }

  expect(() => generate({ ...syntax, group: 'foreign' })).toThrow(
    '$.syntax.group'
  )
  expect(() =>
    generate({
      ...syntax,
      delimiters: { spoiler: [{ marker: '!!', variant: 'bang' }] }
    })
  ).toThrow('$.syntax.delimiters.spoiler')
})

test('Kotlin initializers distinguish string aliases, enums and value classes', () => {
  const options = schema('Options', {
    kind: 'object',
    fields: [
      { name: 'text', required: false, shape: ref('Label'), default: 'hello' },
      { name: 'mode', required: false, shape: ref('Mode'), default: 'brief' },
      { name: 'fallback', required: false, shape: ref('MaybeLabel') },
      { name: 'id', required: false, shape: ref('RuleId'), default: 3 },
      {
        name: 'empty',
        required: false,
        shape: { kind: 'array', items: ref('Label') },
        default: []
      },
      {
        name: 'labels',
        required: false,
        shape: { kind: 'array', items: ref('MaybeLabel') },
        default: ['hello', null]
      }
    ]
  })

  const module = contractModule([
    options,
    schema('Label', ref('Name')),
    schema('Name', { kind: 'string' }),
    schema('MaybeLabel', { kind: 'nullable', inner: ref('Label') }),
    schema('Mode', { kind: 'enum', values: ['brief', 'full'] }),
    schema('RuleId', uint())
  ])

  const kotlin = kotlinContracts('sdk', module, { ids: ['RuleId'] })
  expect(kotlin).toContain('val text: Label = "hello",')
  expect(kotlin).toContain('val mode: Mode = Mode.BRIEF,')
  expect(kotlin).toContain('val fallback: MaybeLabel = null,')
  expect(kotlin).toContain('val id: RuleId = RuleId(3),')
  expect(kotlin).toContain(
    'val empty: kotlin.collections.List<Label> = emptyList(),'
  )

  expect(kotlin).toContain(
    'val labels: kotlin.collections.List<MaybeLabel> = listOf("hello", null),'
  )
})

test('Kotlin escapes keyword properties while preserving their wire names', () => {
  const payload = schema(
    'Condition',
    object({
      when: uint('uint8'),
      is: ref('Match')
    }),
    [
      {
        name: 'Match',
        shape: { kind: 'enum', values: ['constructor', 'toString'] }
      }
    ]
  )

  const module = nodeModule({
    condition: {
      schema: payload,
      structure: { role: 'inline', children: { kind: 'leaf' } }
    }
  })

  const kotlin = kotlinNodes('custom', module)
  expect(kotlin).toContain('val `when`: Int')
  expect(kotlin).toContain('require(`when` >= 0')
  expect(kotlin).toContain('field("is", Condition::`is`,')
  expect(kotlin).toContain('`is` = it[isField]')
  expect(kotlin).toContain('"constructor" to Match.CONSTRUCTOR')
  expect(kotlin).toContain('"toString" to Match.TO_STRING')
})

test('Kotlin numeric defaults preserve the declared type', () => {
  const double = {
    kind: 'number',
    min: -Number.MAX_VALUE,
    max: Number.MAX_VALUE
  } as const

  const kotlin = kotlinContracts(
    'sdk',
    contractModule([
      schema('Options', {
        kind: 'object',
        fields: [
          { name: 'weight', required: false, shape: double, default: 0 },
          { name: 'ratio', required: false, shape: double, default: 0.5 },
          { name: 'scale', required: false, shape: double, default: 1e21 },
          { name: 'offset', required: false, shape: double, default: -0 },
          { name: 'count', required: false, shape: uint('uint32'), default: 1 }
        ]
      })
    ])
  )

  expect(kotlin).toContain('val weight: Double = 0.0,')
  expect(kotlin).toContain('val ratio: Double = 0.5,')
  expect(kotlin).toContain('val scale: Double = 1e+21,')
  expect(kotlin).toContain('val offset: Double = -0.0,')
  expect(kotlin).toContain('val count: Long = 1,')
})

test('plugin modules reject optional fields before host emission', () => {
  const payload = schema(
    'Badge',
    object({ label: { kind: 'string' } }, ['label'])
  )
  expect(() =>
    nodeModule({
      badge: {
        schema: payload,
        structure: { role: 'inline', children: { kind: 'leaf' } }
      }
    })
  ).toThrow('Optional binary field: label')
})

test('TypeScript emits an empty node union for a syntax-only plugin', async () => {
  const generated = await loadGeneratedModule(typescriptNodes(nodeModule({})))
  expect(generated.definitions).toEqual({})
})

test('TypeScript exposes array constraints and enum values through aliases', async () => {
  const labels = schema(
    'Labels',
    object({
      values: ref('ListAlias'),
      ['__proto__']: ref('ListAlias'),
      maybe: ref('MaybeNames')
    }),
    [
      { name: 'ListAlias', shape: ref('Names') },
      {
        name: 'MaybeNames',
        shape: { kind: 'nullable', inner: ref('ListAlias') }
      },
      {
        name: 'Names',
        shape: { kind: 'array', items: ref('Label'), maxItems: 4 }
      },
      { name: 'Label', shape: ref('Name') },
      { name: 'Name', shape: { kind: 'enum', values: ['a', 'b'] } }
    ]
  )

  const module = nodeModule({
    labels: {
      schema: labels,
      structure: { role: 'inline', children: { kind: 'leaf' } }
    }
  })

  const source = typescriptNodes(module)
  expect(source).toContain('"values": ListAlias')
  const generated = await loadGeneratedModule(source)
  expect(generated.contractValues).toMatchObject({ Label: ['a', 'b'] })
  expect(generated.arrayLimits).toEqual({
    Labels: {
      values: { maxItems: 4 },
      ['__proto__']: { maxItems: 4 },
      maybe: { maxItems: 4 }
    }
  })

  const isKnownNode = generated.isKnownNode as (node: unknown) => boolean
  const data = { values: ['a'], ['__proto__']: ['b'], maybe: null }
  expect(isKnownNode({ kind: 'labels', data })).toBe(true)
  expect(
    isKnownNode({
      kind: 'labels',
      data: { ...data, maybe: Array(5).fill('a') }
    })
  ).toBe(false)

  expect(
    isKnownNode({
      kind: 'labels',
      data: { ...data, values: Array(5).fill('a') }
    })
  ).toBe(false)
})

test.each(['NodeVariant', 'DeepReadonly'])(
  'TypeScript rejects conflicting node type %s',
  name => {
    const module = nodeModule({
      badge: {
        schema: schema('Badge', object({ text: ref(name) }), [
          { name, shape: { kind: 'string' } }
        ]),
        structure: { role: 'inline', children: { kind: 'leaf' } }
      }
    })

    expect(() => typescriptNodes(module)).toThrow(
      'Conflicting TypeScript node type: ' + name
    )
  }
)

test('TypeScript keeps platform types accessible when contracts shadow them', async () => {
  const module = contractModule([
    schema('Array', { kind: 'array', items: ref('Record') }),
    schema('Record', object({}))
  ])

  const source = emitTypeScriptDeclarations(planTypeScript(module))
  expect(await typeErrors(source)).toEqual([])
})

test('Rust-exported schemas generate shared host contracts', () => {
  const badge = schema(
    'BadgeData',
    object({ label: { kind: 'string' }, active: { kind: 'boolean' } })
  )

  const key = 'custom::BadgeData'
  const entry = {
    schema: badge,
    structure: { role: 'inline', children: { kind: 'leaf' } }
  } as const
  const module = nodeModule({ [key]: entry })
  const typescript = typescriptNodes(module)

  expect(typescript).toMatch(/kind: "custom::BadgeData"; data: BadgeData/)
  expect(typescript).toContain('export type BadgeData =')

  const go = goNodes(module)

  for (const expected of [
    /Label string/,
    /Active bool/,
    /case BadgeDataName: return &BadgeData\{\}/
  ]) {
    expect(go).toMatch(expected)
  }

  expect(() =>
    goNodes(
      nodeModule({
        [key]: entry,
        'another::BadgeData': {
          ...entry,
          schema: { ...badge, name: 'Badge_Data' }
        }
      })
    )
  ).toThrow('Conflicting Go identifier BadgeData')

  const kotlin = kotlinNodes('plugins.custom', module)
  expect(kotlin).toContain('\ndata class BadgeData(')
  expect(
    kotlinContracts('sdk', contractModule([badge]), { internal: ['BadgeData'] })
  ).toContain('internal data class BadgeData(')
  expect(
    kotlinContracts('sdk', contractModule([badge]), {
      companions: {
        BadgeData: 'val Empty = BadgeData(active = false, label = "")'
      }
    })
  ).toContain(
    'companion object {\n        val Empty = BadgeData(active = false, label = "")'
  )
  expect(kotlin).toContain(
    'fun DocumentBuilder.node(span: Span, payload: BadgeData)'
  )
  expect(kotlin).toContain('node("custom::BadgeData", span, payload)')
  expect(kotlin).toContain('val label: String,')
  expect(kotlin).toContain('val active: Boolean,')
  expect(kotlin).toContain(') : Payload')
  expect(kotlin).toContain(
    '"custom::BadgeData" to nodeDefinition<BadgeData>("inline", Children.Leaf,'
  )
  expect(kotlin).not.toContain('kotlinx.serialization')
  expect(kotlin).not.toContain('.serializer()')
  expect(kotlin).toContain('payload = record<BadgeData>(immutable = true) {')
  expect(kotlin).toContain('field("label", BadgeData::label, StringShape)')
  expect(kotlin).toContain('field("active", BadgeData::active, BooleanShape)')
  expect(kotlin).toContain('construct { BadgeData(')
  expect(kotlin).toContain('label = it[labelField]')
  expect(kotlin).not.toMatch(/budget|charge =|copy =|codec|markdown\.sdk/i)
})

test('Kotlin node schemas describe nullable lists without exposing the budget', () => {
  const labels = schema(
    'Labels',
    object({
      values: {
        kind: 'nullable',
        inner: { kind: 'array', items: { kind: 'string' } }
      }
    })
  )

  const nodes = {
    labels: {
      schema: labels,
      structure: { role: 'inline', children: { kind: 'leaf' } }
    }
  } as const

  const kotlin = kotlinNodes('plugins.custom', nodeModule(nodes))
  expect(kotlin).toContain(
    'immutableRecord("values", Labels::values, NullableShape(ListShape(StringShape)), ::Labels)'
  )
  expect(kotlin).not.toMatch(/PayloadBudget|charge =|copy =|payloadCodec/)
})

test('Kotlin rejects names that collide after type and tag conversion', () => {
  const event = schema('Event', {
    kind: 'union',
    discriminator: 'kind',
    variants: ['firstValue', 'first_value'].map(value =>
      object({ kind: { kind: 'literal', value } })
    )
  })

  expect(() => kotlinContracts('example', contractModule([event]))).toThrow(
    'Conflicting Kotlin variant names in Event: FirstValue'
  )

  const lists = ['List', 'MarkdownList'].map(name => schema(name, object({})))
  expect(() => kotlinContracts('example', contractModule(lists))).toThrow(
    'Conflicting Kotlin type names in example: MarkdownList'
  )
})

test('Kotlin separates contract types and variant names from host symbols', () => {
  const module = nodeModule({
    token: {
      schema: schema(
        'Payload',
        object({ title: { kind: 'string' }, value: ref('String') }),
        [{ name: 'String', shape: object({ text: { kind: 'string' } }) }]
      ),
      structure: { role: 'inline', children: { kind: 'leaf' } }
    }
  })

  const source = kotlinNodes('plugins.example', module)

  expect(source).toContain('data class MarkdownPayload(')
  expect(source).toContain('val title: String')
  expect(source).toContain('val value: MarkdownString')
  expect(source).toContain('MarkdownString::text')
  expect(source).toContain('"token" to nodeDefinition<MarkdownPayload>')

  const event = schema('Event', {
    kind: 'union',
    discriminator: 'type',
    variants: ['string', 'boolean'].map(value =>
      object({ type: { kind: 'literal', value }, label: { kind: 'string' } })
    )
  })

  const serialized = kotlinContracts('example', contractModule([event]))
  expect(serialized).toContain('@SerialName("string")')
  expect(serialized).toContain('data class MarkdownString(')
  expect(serialized).toContain('override val label: String')
})

test('Kotlin distinguishes Markdown lists from collections', () => {
  const list = schema(
    'List',
    object({ labels: { kind: 'array', items: { kind: 'string' } } })
  )

  const nodes = {
    'commonmark.list': {
      schema: list,
      structure: { role: 'block', children: { kind: 'leaf' } }
    }
  } as const

  const kotlin = kotlinNodes('plugins.commonmark', nodeModule(nodes))

  expect(kotlin).toContain('data class MarkdownList(')
  expect(kotlin).toContain('val labels: kotlin.collections.List<String>')
  expect(kotlin).toContain('"commonmark.list" to nodeDefinition<MarkdownList>')
  expect(kotlin).toContain('MarkdownList::labels')
})

test('Kotlin validates nullable arrays and nested element bounds', () => {
  const kotlin = kotlinContracts(
    'plugins.custom',
    contractModule([
      schema(
        'Scores',
        object({
          values: {
            kind: 'nullable',
            inner: {
              kind: 'array',
              maxItems: 5,
              items: {
                kind: 'array',
                minItems: 1,
                items: { kind: 'nullable', inner: uint('uint8', 0, 100) }
              }
            }
          }
        })
      )
    ])
  )

  expect(kotlin).toContain(`values?.let {
            require(it.size <= 5)
            it.forEach {
                require(it.size >= 1)
                it.forEach {
                    it?.let {
                        require(it >= 0 && it <= 100)
                    }
                }
            }
        }`)
})

test('Kotlin string constraints count Unicode scalars, including nested values', () => {
  const kotlin = kotlinContracts(
    'sdk',
    contractModule([
      schema(
        'Label',
        object({
          text: { kind: 'string', minLength: 2, maxLength: 2 },
          lower: { kind: 'nullable', inner: { kind: 'string', minLength: 1 } },
          items: { kind: 'array', items: { kind: 'string', maxLength: 0 } }
        })
      )
    ])
  )

  expect(kotlin).toContain('import jp.traq.markdown.core.unicodeScalarCount')
  expect(kotlin).toContain('require(text.unicodeScalarCount() in 2L..2L)')
  expect(kotlin).toContain('require(it.unicodeScalarCount() >= 1)')
  expect(kotlin).toContain('require(it.unicodeScalarCount() <= 0)')
})

test('Kotlin checks constrained aliases at their use sites and wraps standalone roots', () => {
  const shapes: ContractShape[] = [
    uint('uint8', 0, 6),
    { kind: 'number', min: 0, max: 1 },
    { kind: 'string', minLength: 1 },
    { kind: 'array', items: { kind: 'string' }, maxItems: 2 },
    { kind: 'nullable', inner: { kind: 'array', items: uint('uint16') } }
  ]

  for (const shape of shapes) {
    const result = schema('Result', object({ score: ref('Score') }), [
      { name: 'Score', shape }
    ])

    const nested = kotlinContracts('sdk', contractModule([result]))
    expect(nested).toContain('typealias Score = ')
    expect(nested).toContain('val score: Score')
    expect(nested).toContain('require(')

    const standalone = kotlinContracts(
      'sdk',
      contractModule([schema('Score', shape)])
    )

    expect(standalone).toContain('value class Score(val value:')
    expect(standalone).toContain('require(')
  }
})

test('Kotlin preserves unconstrained aliases and references to checked types', () => {
  const kotlin = kotlinContracts(
    'sdk',
    contractModule([
      schema('ReferenceIdentity', { kind: 'string' }),
      schema('Scores', { kind: 'array', items: ref('Score') }, [
        { name: 'Score', shape: object({ value: uint('uint8', 0, 6) }) }
      ])
    ])
  )

  expect(kotlin).toContain('typealias ReferenceIdentity = String')
  expect(kotlin).toContain('require(value >= 0 && value <= 6)')
  expect(kotlin).toContain('typealias Scores = kotlin.collections.List<Score>')
})

test('Kotlin catalog IDs are distinct uint32 values on the wire', () => {
  const ruleId = schema('RuleId', uint('uint32'))
  const options = { ids: ['RuleId'] }
  const kotlin = kotlinContracts('sdk', contractModule([ruleId]), options)
  expect(kotlin).toContain(
    '@Serializable\n@JvmInline\nvalue class RuleId(val value: Long)'
  )
  expect(() =>
    kotlinContracts(
      'sdk',
      contractModule([schema('RuleId', { kind: 'string' })]),
      options
    )
  ).toThrow('Incompatible Kotlin catalog ID: RuleId')
})

test('Kotlin maps compatible source ranges to Core and keeps wire types internal', () => {
  const markers = (end: ContractShape) =>
    schema(
      'Markers',
      object({ spans: { kind: 'array', items: ref('Range') } }),
      [{ name: 'Range', shape: object({ start: uint('uint32'), end }) }]
    )

  const options = { spans: ['Range'], wireTypes: ['Range'] }
  const kotlin = kotlinContracts(
    'sdk',
    contractModule([markers(uint('uint32'))]),
    options
  )
  expect(kotlin).toContain('internal data class WireRange(')
  expect(kotlin).toContain('val spans: kotlin.collections.List<Span>')
  expect(() =>
    kotlinContracts(
      'sdk',
      contractModule([markers({ kind: 'string' })]),
      options
    )
  ).toThrow('Incompatible Kotlin source span: Range')
})

test('Kotlin preserves enum wire names and rejects ambiguous constants', () => {
  const marker = (values: string[]) =>
    schema('Marker', { kind: 'enum', values })
  const kotlin = kotlinContracts(
    'sdk',
    contractModule([marker(['+', 'orderedList'])])
  )
  expect(kotlin).toContain('@SerialName("+") PLUS')
  expect(kotlin).toContain('@SerialName("orderedList") ORDERED_LIST')
  expect(() =>
    kotlinContracts('sdk', contractModule([marker(['+', 'plus'])]))
  ).toThrow('Conflicting Kotlin enum names in Marker')
})

test('Kotlin resolves referenced union variants and tags before mapping type names', () => {
  const envelope = schema('Envelope', object({ event: ref('Event') }), [
    {
      name: 'Event',
      shape: {
        kind: 'union',
        discriminator: 'kind',
        variants: [ref('Second'), ref('First')]
      }
    },
    {
      name: 'First',
      shape: object({ kind: ref('Tag'), details: ref('List') })
    },
    {
      name: 'Second',
      shape: object({ kind: { kind: 'literal', value: 'second' } })
    },
    { name: 'Tag', shape: { kind: 'literal', value: 'first' } },
    { name: 'List', shape: object({ active: { kind: 'boolean' } }) }
  ])

  const sdk = kotlinContracts('sdk', contractModule([envelope]), {
    wireTypes: ['First', 'Second', 'Tag']
  })

  expect(sdk).toContain('JsonClassDiscriminator("kind")')
  expect(sdk).toContain('data object Second : Event')
  expect(sdk).toContain(
    'data class First(\n        val details: MarkdownList,\n    ) : Event'
  )
  expect(sdk.indexOf('data object Second : Event')).toBeLessThan(
    sdk.indexOf('data class First(')
  )
  expect(sdk).toContain(
    'internal enum class WireTag {\n    @SerialName("first") FIRST,'
  )
  expect(sdk).toContain(
    'internal data class WireFirst(\n    val kind: WireTag,'
  )
  expect(sdk).toContain(
    'internal data class WireSecond(\n    val kind: String,'
  )
  expect(sdk).toContain('require(kind == "second")')

  const plugin = kotlinNodes(
    'plugins.custom',
    nodeModule({
      envelope: {
        schema: envelope,
        structure: { role: 'inline', children: { kind: 'leaf' } }
      }
    })
  )

  expect(plugin).toContain('"second" to singleton(Event.Second)')
  expect(plugin).toContain('"first" to record<Event.First>')
  expect(plugin).toContain(
    'field("details", Event.First::details, immutableRecord("active", MarkdownList::active, BooleanShape, ::MarkdownList))'
  )
  expect(plugin).toContain('discriminator = "kind"')
})

test('node bindings require distinct concrete payload types before selecting a host', () => {
  const structure = { role: 'inline', children: { kind: 'leaf' } } as const
  const payload = { name: 'Message', shape: object({}) }
  const node = (name: string) => ({
    schema: schema(name, ref('Message'), [payload]),
    structure
  })

  expect(() =>
    nodeModule({
      first: node('First'),
      second: node('Second')
    })
  ).toThrow('Duplicate concrete payload type: Message')
})

test('Kotlin requires a record for each node builder', () => {
  const structure = { role: 'inline', children: { kind: 'leaf' } } as const

  expect(() =>
    kotlinNodes(
      'example',
      nodeModule({
        value: { schema: schema('Text', { kind: 'string' }), structure }
      })
    )
  ).toThrow('Expected Kotlin payload record: Text')
})

test('Kotlin detects nested nullability through aliases', () => {
  const module = contractModule([
    schema('MaybeText', { kind: 'nullable', inner: { kind: 'string' } }),
    schema(
      'Options',
      object({ text: { kind: 'nullable', inner: ref('MaybeText') } })
    )
  ])

  expect(() => kotlinContracts('example', module)).toThrow(
    'Nested nullable Kotlin type: MaybeText'
  )
})

test('Kotlin rejects inline and named literals outside binary union tags', () => {
  const fixed = { kind: 'literal', value: 'fixed' } as const

  for (const badge of [
    schema('Badge', object({ kind: fixed })),
    schema('Badge', object({ kind: ref('Tag') }), [
      { name: 'Tag', shape: fixed }
    ])
  ]) {
    const module = nodeModule({
      badge: {
        schema: badge,
        structure: { role: 'inline', children: { kind: 'leaf' } }
      }
    })

    expect(() => kotlinNodes('plugins.custom', module)).toThrow(
      'Unexpected literal in Kotlin payload'
    )
  }
})

test('enum values and collection limits are generated from contracts for host editors', () => {
  const effects = schema(
    'Effects',
    object({
      animations: {
        kind: 'array',
        minItems: 1,
        maxItems: 3,
        items: ref('Animation')
      }
    }),
    [
      {
        name: 'Animation',
        shape: { kind: 'enum', values: ['first', 'second'] }
      }
    ]
  )

  const nodes = {
    'custom::Effects': {
      group: 'custom',
      schema: effects,
      structure: { role: 'inline', children: { kind: 'leaf' } }
    }
  } as const

  const generated = typescriptNodes(nodeModule(nodes))

  expect(generated).toContain(
    '"Animation": Object.freeze(["first", "second"] as const)'
  )

  expect(generated).toContain(
    '"animations": Object.freeze({"minItems":1,"maxItems":3})'
  )

  const kotlin = kotlinNodes('plugins.custom', nodeModule(nodes))
  expect(kotlin).toContain('val animations: kotlin.collections.List<Animation>')
  expect(kotlin).toContain('"first" to Animation.FIRST')

  expect(contractValues.StampAnimation).toContain('rotate')

  expect(contractValues.StampSize).toEqual([
    'none',
    'ex-large',
    'large',
    'small'
  ])

  expect(arrayLimits.StampEffects.animations).toEqual({ maxItems: 5 })
  expect(Object.isFrozen(contractValues.StampAnimation)).toBe(true)
  expect(Object.isFrozen(arrayLimits.StampEffects.animations)).toBe(true)
})
