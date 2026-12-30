import {
  createDocumentSchema,
  defineNode,
  documentLimits
} from '@traq-flavored-markdown/core'
import type { NodeStructure } from '@traq-flavored-markdown/core'
import {
  Document,
  FlatInput,
  createDocument
} from '@traq-flavored-markdown/core/spi'
import type { NodeInput as Node } from '@traq-flavored-markdown/core/spi'
import { expect, test } from 'bun:test'

const valid = () => true

const definitions = [
  defineNode({
    kind: 'text',
    data: valid,
    structure: { role: 'inline', children: { kind: 'leaf' } }
  }),
  defineNode({
    kind: 'paragraph',
    data: valid,
    structure: {
      role: 'block',
      children: { kind: 'roles', roles: ['inline'], nonempty: false }
    }
  }),
  defineNode({
    kind: 'list',
    data: valid,
    structure: {
      role: 'block',
      children: { kind: 'types', types: ['item'], nonempty: true }
    }
  }),
  defineNode({
    kind: 'item',
    data: valid,
    structure: {
      role: 'structural',
      parents: ['list'],
      children: { kind: 'roles', roles: ['block'], nonempty: false }
    }
  }),
  defineNode({
    kind: 'table',
    data: valid,
    structure: {
      role: 'block',
      children: {
        kind: 'sequence',
        prefix: ['header'],
        rest: 'row',
        arityField: 'alignments'
      }
    }
  }),
  defineNode({
    kind: 'header',
    data: valid,
    structure: {
      role: 'structural',
      parents: ['table'],
      children: { kind: 'types', types: ['cell'], nonempty: true }
    }
  }),
  defineNode({
    kind: 'row',
    data: valid,
    structure: {
      role: 'structural',
      parents: ['table'],
      children: { kind: 'types', types: ['cell'], nonempty: true }
    }
  }),
  defineNode({
    kind: 'cell',
    data: valid,
    structure: {
      role: 'structural',
      parents: ['header', 'row'],
      children: { kind: 'roles', roles: ['inline'], nonempty: false }
    }
  })
]

const node = (kind: string, children?: Node[], data: unknown = {}): Node => ({
  kind,
  span: { start: 0, end: 0 },
  data,
  ...(children ? { children } : {})
})

const context = (children: Node[]) =>
  new Document(
    { source: '', children },
    { schema: createDocumentSchema({ definitions }).withUnknownNodes() }
  )

test('child sequences support multiple prefix entries without an arity constraint', () => {
  const sequence = defineNode({
    kind: 'sequence',
    data: valid,
    structure: {
      role: 'opaque',
      children: { kind: 'sequence', prefix: ['first', 'second'], rest: 'rest' }
    }
  })

  const check = (kinds: string[]) =>
    new Document(
      {
        source: '',
        children: [
          node(
            'sequence',
            kinds.map(kind => node(kind))
          )
        ]
      },
      {
        schema: createDocumentSchema({
          definitions: [sequence]
        }).withUnknownNodes()
      }
    )

  expect(() => check(['first', 'second'])).not.toThrow()
  expect(() => check(['first', 'second', 'rest', 'rest'])).not.toThrow()
  expect(() => check(['first'])).toThrow(/children/)
  expect(() => check(['second', 'first'])).toThrow(/children/)
  expect(() => check(['first', 'second', 'first'])).toThrow(/children/)
})

test('node contracts reject malformed leaves, lists, roles and tables before dispatch', () => {
  const cell = () => node('cell', [node('text')])

  for (const malformed of [
    node('text', [node('text')]),
    node('paragraph', [node('list', [node('item')])]),
    node('paragraph', [node('unknown')]),
    node('list'),
    node('list', [node('paragraph')]),
    node('table', [], { alignments: ['left'] }),
    node('table', [node('row', [cell()])], { alignments: ['left'] }),
    node('table', [node('header', [cell(), cell()])], { alignments: ['left'] }),
    node('table', [node('header', [cell()]), node('header', [cell()])], {
      alignments: ['left']
    })
  ]) {
    expect(() => context([malformed])).toThrow(/Invalid node children/)
  }

  expect(() =>
    context([
      node('list', [node('item', [node('paragraph', [node('text')])])]),
      node('table', [node('header', [cell()]), node('row', [cell()])], {
        alignments: [null]
      }),
      node('unknown', [node('text')])
    ])
  ).not.toThrow()
})

test('only nodes that require a parent are excluded from document roots', () => {
  expect(() => context([node('text')])).not.toThrow()

  for (const root of [
    node('item'),
    node('header', [node('cell')]),
    node('row', [node('cell')]),
    node('cell')
  ]) {
    expect(() => context([root])).toThrow(/Invalid node parent/)
  }
})

test('tree and flat inputs require a known direct parent even in an open schema', () => {
  const schema = createDocumentSchema({ definitions }).withUnknownNodes()

  for (const kind of ['list', 'unknown']) {
    const tree = { source: '', children: [node(kind, [node('item')])] }
    const flat = new FlatInput('', [
      { node: node(kind), parent: -1, end: 2 },
      { node: node('item'), parent: 0, end: 2 }
    ])

    for (const input of [tree, flat]) {
      const opaque = new Document(input)

      if (kind === 'list') {
        expect(() => createDocument({ schema, input })).not.toThrow()
        expect(() => opaque.withSchema(schema)).not.toThrow()
        continue
      }

      expect(() => createDocument({ schema, input })).toThrow(
        /Invalid node parent/
      )
      expect(() => opaque.withSchema(schema)).toThrow(
        expect.objectContaining({
          code: 'invalid_document',
          message: 'Invalid node parent: item',
          path: '$.children[0].children[0]'
        })
      )
    }
  }
})

test('the active schema must declare the direct parent of an unrestricted container', () => {
  const owner = defineNode({ kind: 'owner', data: valid })
  const wrapper = defineNode({ kind: 'wrapper', data: valid })
  const part = defineNode({
    kind: 'part',
    data: valid,
    structure: {
      role: 'structural',
      parents: ['owner'],
      children: { kind: 'any' }
    }
  })

  const complete = createDocumentSchema({ definitions: [owner, wrapper, part] })
  const partial = createDocumentSchema({
    definitions: [part]
  }).withUnknownNodes()
  const input = { source: '', children: [node('owner', [node('part')])] }
  const document = createDocument({ schema: complete, input })

  expect(() => createDocument({ schema: partial, input })).toThrow(
    /Invalid node parent/
  )
  expect(() => document.withSchema(partial)).toThrow(/Invalid node parent/)
  expect(() =>
    createDocument({
      schema: complete,
      input: {
        source: '',
        children: [node('owner', [node('wrapper', [node('part')])])]
      }
    })
  ).toThrow(/Invalid node parent/)
})

test('parent declarations are immutable sets when comparing schemas', () => {
  const part = (parents: string[]) =>
    defineNode({
      kind: 'part',
      data: valid,
      structure: {
        role: 'structural',
        parents,
        children: { kind: 'leaf' }
      }
    })

  const parents = ['row', 'header']
  const definition = part(parents)
  const schema = createDocumentSchema({ definitions: [definition] })
  const document = createDocument({
    schema,
    input: { source: '', children: [] }
  })

  parents.push('other')

  expect(definition.structure.parents).toEqual(['header', 'row'])
  expect(Object.isFrozen(definition.structure.parents)).toBe(true)
  expect(() =>
    document.withSchema(
      createDocumentSchema({ definitions: [part(['header', 'row'])] })
    )
  ).not.toThrow()
  expect(() =>
    document.withSchema(createDocumentSchema({ definitions: [part(['row'])] }))
  ).toThrow(/Conflicting/)

  for (const invalid of [[], [''], ['row', 'row'], Array<string>(1)]) {
    expect(() => part(invalid)).toThrow(/parent/)
  }
})

test('custom nodes declare roles and conflicting declarations do not poison a context', () => {
  const input = { source: '', children: [node('paragraph', [node('custom')])] }

  const custom = defineNode({
    kind: 'custom',
    data: valid,
    structure: {
      role: 'inline',
      children: { kind: 'leaf' }
    }
  })

  const context = new Document(input, {
    schema: createDocumentSchema({
      definitions: [...definitions, custom]
    }).withUnknownNodes()
  })

  const conflict = defineNode({
    kind: 'custom',
    data: valid,
    structure: {
      role: 'block',
      children: { kind: 'leaf' }
    }
  })

  expect(() =>
    context.withSchema(
      createDocumentSchema({ definitions: [conflict] }).withUnknownNodes()
    )
  ).toThrow(/Conflicting/)

  expect(() =>
    context.withSchema(
      createDocumentSchema({
        definitions: [...definitions, custom]
      }).withUnknownNodes()
    )
  ).not.toThrow()

  expect(() =>
    context.withSchema(
      createDocumentSchema({
        definitions: [
          defineNode({
            kind: 'custom',
            data: () => false,
            structure: custom.structure
          })
        ]
      }).withUnknownNodes()
    )
  ).toThrow(/payload/)

  expect(() =>
    context.withSchema(
      createDocumentSchema({
        definitions: [...definitions, custom]
      }).withUnknownNodes()
    )
  ).not.toThrow()
})

test('all source nodes are snapshotted before a user validator executes', () => {
  const child = { ...node('text') }
  const children = [child]
  const parent = node('paragraph', children)

  const mutate = defineNode({
    kind: 'paragraph',
    data: () => {
      child.kind = 'list'
      children.push(node('unknown'))
      return true
    },
    structure: definitions[1]!.structure
  })

  const context = new Document(
    { source: '', children: [parent] },
    { schema: createDocumentSchema({ definitions: [mutate, definitions[0]!] }) }
  )

  expect(context.children[0]!.children!.map(node => node.kind)).toEqual([
    'text'
  ])
})

test('definition metadata is copied and mutable structural definitions are revalidated', () => {
  const roles: ('inline' | 'block')[] = ['inline']

  const definition = defineNode({
    kind: 'parent',
    data: valid,
    structure: {
      role: 'block',
      children: { kind: 'roles', roles, nonempty: false }
    }
  })

  roles.push('block')

  expect(definition.structure.children).toEqual({
    kind: 'roles',
    roles: ['inline'],
    nonempty: false
  })

  let calls = 0

  const external = {
    ...definitions[0]!,

    validateData: () => {
      calls++
      return true
    }
  }

  const context = new Document(
    { source: '', children: [node('text')] },
    { schema: createDocumentSchema({ definitions: [external] }) }
  )

  context.withSchema(createDocumentSchema({ definitions: [external] }))
  expect(calls).toBe(2)
  external.validateData = () => false

  expect(() =>
    context.withSchema(createDocumentSchema({ definitions: [external] }))
  ).toThrow(/payload/)
})

test('a derived document cannot hide records from schema or limit checks', () => {
  class FilteredDocument extends Document {
    override walk() {
      return super.walk([])
    }

    override get nodeCount() {
      return 0
    }
  }

  const input = { source: '', children: [node('wrapper', [node('unknown')])] }
  const schema = createDocumentSchema({
    definitions: [defineNode({ kind: 'wrapper', data: valid })]
  })

  expect(() => new FilteredDocument(input, { schema })).toThrow(
    expect.objectContaining({
      path: '$.children[0].children[0]',
      nodePath: [0, 0]
    })
  )

  const filtered = new FilteredDocument(input)
  expect(() =>
    createDocument({
      input: filtered,
      schema: schema.withUnknownNodes(),
      limits: { ...documentLimits, nodes: 1 }
    })
  ).toThrow(expect.objectContaining({ resource: 'nodes', limit: 1, actual: 2 }))
})

test('explicit locations keep the full path and ordered, immutable ancestors', () => {
  const first = node('paragraph', [node('text')])
  const second = node('paragraph', [node('text'), node('text')])
  const document = new Document({ source: '', children: [first, second] })
  const root = document.children[1]!
  const location = document.location(root.children[1]!)

  expect(location).toEqual({
    ancestors: [root],
    index: 1,
    path: '$.children[1].children[1]'
  })
  expect(Object.isFrozen(location)).toBe(true)
  expect(Object.isFrozen(location.ancestors)).toBe(true)
  expect(document.location(root).path).toBe('$.children[1]')
})

test('parent constraints and diagnostics use the stored tree even in a derived view', () => {
  class ProjectedDocument extends Document {
    override parentOf() {
      return this.nodeAt(0)
    }

    override location(): never {
      throw new Error('Location is unavailable in this view')
    }
  }

  const schema = createDocumentSchema({ definitions })
  const input = {
    source: '',
    children: [node('list', [node('item')]), node('item')]
  }

  expect(() => new ProjectedDocument(input, { schema })).toThrow(
    expect.objectContaining({ path: '$.children[1]', nodePath: [1] })
  )
})

test('reentrant validators cannot drop a structure while leaving its cached identity', () => {
  const context = new Document({
    source: '',
    children: [node('trigger'), node('parent', [node('custom')])]
  })

  const parent = defineNode({
    kind: 'parent',
    data: valid,
    structure: {
      role: 'block',
      children: { kind: 'roles', roles: ['opaque'], nonempty: false }
    }
  })

  const trigger = defineNode({
    kind: 'trigger',
    data: () => {
      context.withSchema(
        createDocumentSchema({ definitions: [parent] }).withUnknownNodes()
      )
      return true
    }
  })

  expect(() =>
    context.withSchema(
      createDocumentSchema({ definitions: [trigger] }).withUnknownNodes()
    )
  ).toThrow(/not reentrant/)

  context.withSchema(
    createDocumentSchema({ definitions: [parent] }).withUnknownNodes()
  )

  const custom = defineNode({
    kind: 'custom',
    data: valid,
    structure: {
      role: 'inline',
      children: { kind: 'leaf' }
    }
  })

  expect(() =>
    context.withSchema(
      createDocumentSchema({ definitions: [parent, custom] }).withUnknownNodes()
    )
  ).toThrow(/Invalid node children/)

  expect(() =>
    context.withSchema(
      createDocumentSchema({ definitions: [parent] }).withUnknownNodes()
    )
  ).not.toThrow()
})

test('owned definitions retain the same metadata values that were checked', () => {
  let roles = 0
  let kinds = 0

  const structure = {
    get role() {
      return ++roles === 1 ? 'inline' : 'unchecked'
    },

    children: {
      get kind() {
        return ++kinds === 1 ? 'leaf' : 'unchecked'
      }
    }
  } as NodeStructure

  const definition = defineNode({ kind: 'custom', data: valid, structure })

  expect(definition.structure).toEqual({
    role: 'inline',
    children: { kind: 'leaf' }
  })

  expect([roles, kinds]).toEqual([1, 1])
})
