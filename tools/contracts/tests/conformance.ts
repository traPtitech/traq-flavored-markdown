import { object, ref, schema, uint } from './fixtures.ts'

export const settings = schema(
  'Settings',
  {
    kind: 'object',
    fields: [
      { name: 'action', required: true, shape: ref('Action') },
      {
        name: 'enabled',
        required: false,
        shape: { kind: 'boolean' },
        default: true
      },
      {
        name: 'mode',
        required: false,
        shape: ref('Mode'),
        default: 'constructor'
      },
      { name: 'label', required: false, shape: ref('Label'), default: 'auto' },
      {
        name: 'samples',
        required: false,
        shape: { kind: 'array', items: uint('uint8', 0, 200), maxItems: 2 },
        default: [7]
      }
    ]
  },
  [
    {
      name: 'Action',
      shape: {
        kind: 'union',
        discriminator: 'kind',
        variants: [
          object({ kind: { kind: 'literal', value: 'select' }, id: uint() }),
          object({
            kind: { kind: 'literal', value: 'rename' },
            title: { kind: 'string', minLength: 1, maxLength: 2 }
          })
        ]
      }
    },
    {
      name: 'Mode',
      shape: { kind: 'enum', values: ['constructor', 'toString'] }
    },
    { name: 'Label', shape: ref('MaybeLabel') },
    {
      name: 'MaybeLabel',
      shape: { kind: 'nullable', inner: { kind: 'string' } }
    }
  ]
)
