import {
  createDocumentSchema,
  defineNode,
  documentLimits
} from '@traq-flavored-markdown/core'
import { createRenderer, html } from '@traq-flavored-markdown/core/renderer'
import {
  type NodeInput,
  createDocument
} from '@traq-flavored-markdown/core/spi'
import { expect, test } from 'bun:test'

const opaqueSchema = createDocumentSchema().withUnknownNodes()

test('rendering a link label propagates link context through descendants within one call', () => {
  const anchor = defineNode({ kind: 'anchor', data: () => true })
  const wrapper = defineNode({ kind: 'wrapper', data: () => true })
  const reset = defineNode({ kind: 'reset', data: () => true })
  const value = defineNode({ kind: 'value', data: () => true })
  const document = createDocument({
    schema: createDocumentSchema({
      definitions: [anchor, wrapper, reset, value]
    }),
    input: {
      source: 'x',
      children: [
        ['anchor', 'wrapper', 'reset', 'value'].reduceRight<
          NodeInput | undefined
        >(
          (child, kind) => ({
            kind,
            data: {},
            span: { start: 0, end: 1 },
            children: child ? [child] : []
          }),
          undefined
        )!
      ]
    }
  })

  const view = createRenderer(handlers => {
    handlers.add(anchor, (_n, ctx) =>
      ctx.element('a', {}, ctx.renderChildren('', { insideLink: true }))
    )
    handlers.add(wrapper, (n, ctx) => ctx.renderNode(n.children[0]!))
    handlers.add(reset, (_n, ctx) =>
      ctx.renderChildren('', { insideLink: false })
    )
    handlers.add(value, (_n, ctx) => (ctx.insideLink ? 'label' : 'outside'))
  })

  expect(view.render(document)).toBe('<a>label</a>')
  expect(view.render(document, { roots: [document.nodeAt(3)] })).toBe('outside')
  expect(view.render(document)).toBe('<a>label</a>')
})

test('every render plan node must belong to the document before dispatch', () => {
  let calls = 0
  const text = defineNode({ kind: 'text', data: () => true })
  const view = createRenderer(handlers =>
    handlers.add(text, () => {
      calls++
      return 'text'
    })
  )
  const input = {
    source: 'x',
    children: [{ kind: 'text', data: {}, span: { start: 0, end: 1 } }]
  }
  const schema = createDocumentSchema({ definitions: [text] })
  const document = createDocument({ schema, input })
  const foreign = createDocument({ schema, input }).nodeAt(0)

  for (const plan of [
    { roots: [foreign] },
    { changes: [{ kind: 'omit', node: foreign }] },
    {
      changes: [{ kind: 'replaceChildren', node: foreign, text: 'replacement' }]
    }
  ] as const) {
    expect(() => view.render(document, plan)).toThrow(/does not belong/)
  }

  const copy = createDocument({
    schema,
    input: { source: input.source, children: document.children }
  })
  expect(() => view.render(copy, { roots: document.children })).toThrow(
    /owned snapshot/
  )
  expect(calls).toBe(0)
})

test('typed handlers reuse the documents validated payload and snapshot', () => {
  let validations = 0
  const text = defineNode({
    kind: 'text',
    data: (value): value is { value: string } => {
      validations++
      return (
        !!value &&
        typeof value === 'object' &&
        'value' in value &&
        typeof value.value === 'string'
      )
    }
  })
  const schema = createDocumentSchema({ definitions: [text] })
  const view = createRenderer(handlers =>
    handlers.add(text, node => node.data.value)
  )
  const node = {
    kind: 'text',
    data: { value: '<猫>' },
    span: { start: 0, end: 0 }
  }
  const input = { source: '', children: [node] }
  const document = createDocument({ schema, input })

  expect(view.render(document)).toBe('&lt;猫&gt;')
  node.data.value = 'edited'
  expect(view.render(document)).toBe('&lt;猫&gt;')
  expect(validations).toBe(1)
  expect(view.render(createDocument({ schema, input }))).toBe('edited')
  expect(() =>
    createDocument({
      schema,
      input: {
        ...input,
        children: [{ ...node, data: { value: 42 } }]
      }
    })
  ).toThrow(/Invalid node payload/)
})

test('subtree rendering keeps ancestry and escapes replacement text', () => {
  const container = defineNode({ kind: 'container', data: () => true })
  const text = defineNode({ kind: 'text', data: () => true })
  const view = createRenderer(handlers => {
    handlers.add(container, (_node, ctx) =>
      html.fragment('[', ctx.renderChildren(), ']')
    )
    handlers.add(
      text,
      (_node, ctx) =>
        ctx.ancestors.map(parent => parent.kind).join('/') + ctx.index
    )
  })

  const span = { start: 0, end: 0 }
  const child = { kind: 'text', data: {}, span }
  const document = createDocument({
    schema: createDocumentSchema({
      definitions: [container, text]
    }),
    input: {
      source: '',
      children: [{ kind: 'container', data: {}, span, children: [child] }]
    }
  })
  expect(view.render(document, { roots: [document.nodeAt(1)] })).toBe(
    'container0'
  )
  expect(
    view.render(document, {
      changes: [
        { kind: 'replaceChildren', node: document.nodeAt(0), text: '<new>' }
      ]
    })
  ).toBe('[&lt;new&gt;]')
})

test('fallback preserves BOM and cyclic documents fail before rendering', () => {
  const input = {
    source: '\uFEFFx',
    children: [{ kind: 'unknown', data: {}, span: { start: 0, end: 4 } }]
  }
  expect(
    createRenderer(() => undefined).render(
      createDocument({ input, schema: opaqueSchema })
    )
  ).toBe('\uFEFFx')
  const children: NodeInput[] = []
  const cycle = {
    kind: 'cycle',
    data: {},
    span: { start: 0, end: 0 },
    children
  }
  children.push(cycle)
  expect(() =>
    createDocument({ input: { source: '', children }, schema: opaqueSchema })
  ).toThrow(/tree/)
})

test('invalid Unicode is rejected in source, node kinds, payload keys and payload values', () => {
  const node = { kind: 'text', data: {}, span: { start: 0, end: 0 } }

  const documents = [
    { source: '\uD800', children: [] },
    { source: '', children: [{ ...node, kind: '\uDC00' }] },
    { source: '', children: [{ ...node, data: { value: '\uD800' } }] },
    { source: '', children: [{ ...node, data: { '\uDC00': 'value' } }] }
  ]

  for (const document of documents) {
    expect(() =>
      createDocument({ input: document, schema: opaqueSchema })
    ).toThrow(/surrogate/)
  }

  expect(
    createDocument({
      input: {
        source: '',
        children: [{ ...node, data: { value: 'é😀\uFEFF' } }]
      },
      schema: opaqueSchema
    }).children[0]!.data
  ).toEqual({ value: 'é😀\uFEFF' })
})

test('limits are finite integers and payload allocations are bounded before validation callbacks', () => {
  for (const value of [NaN, Infinity, -1, 0.5, Number.MAX_SAFE_INTEGER + 1]) {
    for (const key of ['sourceBytes', 'payloadBytes', 'nodes', 'depth']) {
      expect(() =>
        createDocument({
          input: { source: '', children: [] },
          schema: opaqueSchema,
          limits: {
            ...documentLimits,
            [key]: value
          }
        })
      ).toThrow(/finite nonnegative integers/)
    }
  }

  let validations = 0

  const definitions = [
    defineNode({
      kind: 'text',
      data: () => {
        validations++
        return true
      }
    })
  ]

  const node = {
    kind: 'text',
    data: { value: 'é'.repeat(20) },
    span: { start: 0, end: 0 }
  }

  expect(() =>
    createDocument({
      input: { source: '', children: [node] },
      schema: createDocumentSchema({ definitions }),
      limits: {
        ...documentLimits,
        payloadBytes: 32
      }
    })
  ).toThrow(/payload byte limit/)

  expect(() =>
    createDocument({
      input: { source: '', children: [{ ...node, data: new Array(1000) }] },
      schema: createDocumentSchema({ definitions }),
      limits: { ...documentLimits, payloadBytes: 32 }
    })
  ).toThrow(/payload byte limit/)

  expect(validations).toBe(0)
  const small = { ...node, data: { value: 'abcdefgh' } }

  expect(() =>
    createDocument({
      input: { source: '', children: [small, { ...small }] },
      schema: opaqueSchema,
      limits: { ...documentLimits, payloadBytes: 15 }
    })
  ).toThrow(/payload byte limit/)

  expect(
    createDocument({
      input: { source: '', children: [] },
      schema: opaqueSchema,
      limits: {
        sourceBytes: 0,
        payloadBytes: 0,
        nodes: 0,
        depth: 0
      }
    }).children
  ).toEqual([])
})

test('external AST and payload accessors are rejected without invoking them', () => {
  let getters = 0

  const getter = () => {
    getters++
    return 'value'
  }

  const node = { kind: 'text', data: {}, span: { start: 0, end: 0 } }

  const documents = [
    Object.defineProperty({ children: [] }, 'source', {
      get: getter,
      enumerable: true
    }),
    {
      source: '',
      children: [
        Object.defineProperty({ ...node }, 'span', {
          get: getter,
          enumerable: true
        })
      ]
    },
    {
      source: '',
      children: [
        {
          ...node,
          span: Object.defineProperty({ end: 0 }, 'start', {
            get: getter,
            enumerable: true
          })
        }
      ]
    },
    {
      source: '',
      children: [
        {
          ...node,
          data: Object.defineProperty({}, 'value', {
            get: getter,
            enumerable: true
          })
        }
      ]
    },
    {
      source: '',
      children: Object.defineProperty([node], '0', { get: getter })
    }
  ]

  for (const document of documents) {
    expect(() =>
      createDocument({ input: document as never, schema: opaqueSchema })
    ).toThrow(/accessors/)
  }

  expect(getters).toBe(0)
  const coercible = { valueOf: getter }

  expect(() =>
    createDocument({
      input: {
        source: '',
        children: [{ ...node, span: { start: coercible, end: 0 } }]
      } as never,
      schema: opaqueSchema
    })
  ).toThrow(/span/)

  expect(getters).toBe(0)
})

test('validation callbacks cannot change captured kinds, spans or expand scheduled siblings', () => {
  const node = { kind: 'text', data: {}, span: { start: 0, end: 1 } }
  const children = [node]

  const context = createDocument({
    input: { source: 'x', children },
    schema: createDocumentSchema({
      definitions: [
        defineNode({
          kind: 'text',
          data: () => {
            node.kind = 'changed'
            node.span.end = 1000

            children.push({
              kind: 'foreign',
              data: {},
              span: { start: 0, end: 1 }
            })

            return true
          }
        })
      ]
    })
  })

  expect(context.children).toHaveLength(1)
  expect(context.children[0]!.kind).toBe('text')
  expect(context.children[0]!.span).toEqual({ start: 0, end: 1 })
})

test('a schema captures a changing external declaration before consumers run', () => {
  let reads = 0

  const declaration = {
    ...defineNode({ kind: 'text', data: () => false }),

    get kind() {
      return ++reads === 1 ? 'text' : 'different'
    }
  }

  const schema = createDocumentSchema({ definitions: [declaration] })

  expect(() =>
    createDocument({
      schema,
      input: {
        source: '',
        children: [{ kind: 'text', data: {}, span: { start: 0, end: 0 } }]
      }
    })
  ).toThrow(/Invalid node payload/)
  expect(reads).toBe(1)
})

test('parent distances are positive integers counted from the immediate parent', () => {
  const ancestor = defineNode({ kind: 'ancestor', data: () => true })
  const leaf = defineNode({ kind: 'child', data: () => true })
  const renderer = createRenderer(handlers => {
    handlers.add(ancestor, (_node, ctx) => ctx.renderChildren())
    handlers.add(leaf, (_node, ctx) => {
      const parent = ctx.parent(ancestor)
      expect(ctx.ancestors).toBe(ctx.ancestors)
      expect(Object.isFrozen(ctx.ancestors)).toBe(true)
      expect(ctx.ancestors[1]).toBe(parent)
      expect(ctx.ancestors[0]).toBe(ctx.parent(ancestor, 2))

      for (const distance of [0, -1, 1.5, NaN, Infinity, 3]) {
        expect(ctx.parent(ancestor, distance)).toBeUndefined()
      }

      return 'child'
    })

    handlers.attributes(leaf, {})
    handlers.attributes(leaf, {})
  })

  const child = { kind: 'child', data: {}, span: { start: 0, end: 1 } }
  const inner = { ...child, kind: 'ancestor', children: [child] }
  const outer = { ...inner, children: [inner] }
  const document = createDocument({
    schema: createDocumentSchema({
      definitions: [ancestor, leaf]
    }),
    input: {
      source: 'x',
      children: [outer]
    }
  })
  expect(renderer.render(document)).toBe('child')
})
