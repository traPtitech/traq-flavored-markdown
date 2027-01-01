import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

import { kotlinContracts, kotlinNodes } from '../emitters/kotlin/contracts.ts'
import { pluginSyntax } from '../emitters/syntax.ts'
import { contractModule } from '../model/module.ts'
import { nodeModule } from '../model/nodes.ts'
import { parseSyntax } from '../model/syntax.ts'
import { settings, nodes as settingsNodes } from './conformance.ts'
import { object, ref, schema, uint } from './fixtures.ts'

const contracts = contractModule([
  schema('Options', {
    kind: 'object',
    fields: [
      {
        name: 'when',
        shape: ref('Selection'),
        required: false,
        default: 'constructor'
      },
      {
        name: 'is',
        shape: { kind: 'boolean' },
        required: false,
        default: true
      },
      { name: 'id', shape: ref('Id'), required: false, default: 3 },
      { name: 'fallback', shape: ref('MaybeLabel'), required: false },
      {
        name: 'labels',
        shape: { kind: 'array', items: ref('MaybeLabel'), maxItems: 2 },
        required: false,
        default: ['ok', null]
      }
    ]
  }),
  schema('Weight', { kind: 'number', min: -1e20, max: 1e20 }),
  schema('Rating', { kind: 'nullable', inner: uint('uint8', 0, 6) }),
  schema('Score', uint('uint8', 0, 6)),
  schema('Scores', { kind: 'array', items: ref('Score'), maxItems: 2 }),
  schema(
    'Batch',
    {
      kind: 'object',
      fields: [
        {
          name: 'rating',
          shape: ref('Rating'),
          required: false,
          default: 1
        },
        {
          name: 'scores',
          shape: ref('Scores'),
          required: false,
          default: [0, 6]
        },
        {
          name: 'tags',
          shape: ref('Tags'),
          required: false,
          default: ['ok', null]
        }
      ]
    },
    [
      {
        name: 'Tags',
        shape: { kind: 'array', items: ref('MaybeTag'), maxItems: 2 }
      },
      { name: 'MaybeTag', shape: { kind: 'nullable', inner: ref('Tag') } },
      { name: 'Tag', shape: ref('ShortTag') },
      {
        name: 'ShortTag',
        shape: { kind: 'string', minLength: 1, maxLength: 2 }
      }
    ]
  ),
  schema('Selection', ref('Mode')),
  schema('Mode', { kind: 'enum', values: ['constructor', 'toString'] }),
  schema('Id', ref('RuleId')),
  schema('RuleId', uint()),
  schema('MaybeLabel', { kind: 'nullable', inner: ref('Label') }),
  schema('Label', { kind: 'string' }),
  schema('Value', {
    kind: 'union',
    discriminator: 'type',
    variants: ['string', 'boolean'].map(value =>
      object({ type: { kind: 'literal', value }, label: { kind: 'string' } })
    )
  })
])

const nodes = nodeModule({
  token: {
    schema: schema(
      'Payload',
      object({ label: { kind: 'string' }, value: ref('String') }),
      [{ name: 'String', shape: object({ text: { kind: 'string' } }) }]
    ),
    structure: { role: 'inline', children: { kind: 'leaf' } }
  },
  notification: {
    schema: schema('Notification', ref('Message'), [
      { name: 'Message', shape: object({ event: ref('Action') }) },
      { name: 'Action', shape: ref('Event') },
      {
        name: 'Event',
        shape: {
          kind: 'union',
          discriminator: 'kind',
          variants: [
            object({
              kind: { kind: 'literal', value: 'open' },
              when: uint('uint8')
            }),
            object({ kind: { kind: 'literal', value: 'close' } })
          ]
        }
      }
    ]),
    structure: { role: 'inline', children: { kind: 'leaf' } }
  },
  condition: {
    schema: schema(
      'Condition',
      object({ when: uint('uint8'), is: ref('Match') }),
      [
        {
          name: 'Match',
          shape: { kind: 'enum', values: ['constructor', 'toString'] }
        }
      ]
    ),
    structure: { role: 'inline', children: { kind: 'leaf' } }
  }
})

const syntax = parseSyntax(
  {
    group: 'when',
    members: ['class'],
    delimiters: { class: [{ marker: '?', variant: 'question' }] }
  },
  'when'
)

const output = process.argv[2]
if (!output) throw new Error('Expected Kotlin fixture directory')

await mkdir(output, { recursive: true })

await writeFile(
  path.join(output, 'GeneratedSettings.kt'),
  kotlinContracts('fixtures.shared', contractModule([settings]))
)

await writeFile(
  path.join(output, 'GeneratedSettingsNodes.kt'),
  kotlinNodes('fixtures.payload', nodeModule(settingsNodes))
)

await writeFile(
  path.join(output, 'GeneratedOptions.kt'),
  kotlinContracts('fixtures', contracts, { ids: ['RuleId'] })
)

await writeFile(
  path.join(output, 'GeneratedNodes.kt'),
  kotlinNodes('plugins.when', nodes)
)

await writeFile(
  path.join(output, 'GeneratedSyntax.kt'),
  pluginSyntax(syntax).kotlin
)
