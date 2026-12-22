import type { DeepReadonly, Node, NodeVariant } from './ast.js'
import {
  type FlatInput,
  type FlatRecord,
  type Location,
  readDocumentLimits,
  snapshotDocument
} from './document/snapshot.js'
import { DocumentValidationError } from './errors.js'
import { documentLimits } from './generated/limits.js'
import type { NodeDefinition } from './nodes.js'
import { type DocumentSchema, opaqueDocumentSchema } from './schema.js'
import type { SourceText } from './source.js'
import type { DocumentTree } from './spi.js'

export { documentLimits } from './generated/limits.js'

export interface DocumentLimits {
  sourceBytes: number
  payloadBytes: number
  nodes: number
  depth: number
}

export interface DocumentOptions<Variant extends NodeVariant = NodeVariant> {
  schema?: DocumentSchema<Variant> | undefined
  limits?: Readonly<DocumentLimits> | undefined
}

/** Owns a validated snapshot so consumers can share one tree independently of the caller's input. */
export class Document<Variant extends NodeVariant = NodeVariant> {
  readonly children: readonly Node<Variant>[]
  readonly source: SourceText
  #ids: WeakMap<object, number>
  #records: readonly (FlatRecord & { index: number })[]
  readonly #depth: number
  readonly #payloadBytes: number
  #validated = new Set<DocumentSchema>()
  #validating = false

  constructor(
    document: DocumentTree | FlatInput,
    options: DocumentOptions<Variant> & { schema: DocumentSchema<Variant> }
  )

  constructor(
    document: DocumentTree | FlatInput,
    ...options: NodeVariant extends Variant
      ? [options?: Omit<DocumentOptions<Variant>, 'schema'>]
      : never
  )

  constructor(
    document: DocumentTree | FlatInput,
    {
      schema = opaqueDocumentSchema as DocumentSchema<Variant>,
      limits = documentLimits
    }: DocumentOptions<Variant> = {}
  ) {
    const owned = snapshotDocument(document, limits)
    this.children = owned.children as unknown as readonly Node<Variant>[]
    this.source = owned.source
    this.#ids = owned.ids
    this.#records = owned.records
    this.#depth = owned.depth
    this.#payloadBytes = owned.payloadBytes

    this.withSchema(schema)
    Object.freeze(this)
  }

  /** Resolve either a caller node or a snapshot node; external nodes are rejected. */
  node(value: Node): Node<Variant> {
    return this.nodeAt(this.indexOf(value))
  }

  get nodeCount() {
    return this.#records.length
  }

  indexOf(value: Node): number {
    const id = this.#ids.get(value)
    if (id === undefined) {
      throw new TypeError('Node does not belong to this document')
    }

    return id
  }

  nodeAt(id: number): Node<Variant> {
    const record = this.#records[id]
    if (!Number.isSafeInteger(id) || !record) {
      throw new RangeError('Node ID out of range')
    }
    return record.node as Node<Variant>
  }

  *childrenOf(parent?: Node): Generator<Node<Variant>> {
    const first = parent ? this.indexOf(parent) + 1 : 0
    const end = parent ? this.subtreeEnd(parent) : this.nodeCount
    for (let id = first; id < end; id = this.#records[id]!.end) {
      yield this.nodeAt(id)
    }
  }

  parentOf(node: Node) {
    const parent = this.#records[this.indexOf(node)]!.parent
    return parent < 0 ? undefined : this.nodeAt(parent)
  }

  subtreeEnd(node: Node) {
    return this.#records[this.indexOf(node)]!.end
  }

  previousSiblingOf(node: Node) {
    const row = this.#records[this.indexOf(node)]!
    const siblings =
      row.parent < 0 ? this.children : this.nodeAt(row.parent).children
    return siblings[row.index - 1]
  }

  nextSiblingOf(node: Node) {
    const row = this.#records[this.indexOf(node)]!
    return this.#records[row.end]?.parent === row.parent
      ? this.nodeAt(row.end)
      : undefined
  }

  location(value: Node): Location<Variant> {
    const row = this.#records[this.indexOf(value)]!
    const ancestors: Node<Variant>[] = []
    let path = '.children[' + row.index + ']'

    for (let id = row.parent; id >= 0; id = this.#records[id]!.parent) {
      ancestors.push(this.nodeAt(id))
      path = '.children[' + this.#records[id]!.index + ']' + path
    }

    return Object.freeze({
      ancestors: Object.freeze(ancestors.reverse()),
      index: row.index,
      path: '$' + path
    })
  }

  hasDefinition(definition: NodeDefinition): boolean {
    return [...this.#validated].some(schema => schema.hasDefinition(definition))
  }

  /** Narrow owned, validated data without running its payload validator again. */
  matches<Selected extends NodeVariant>(
    node: Node,
    definition: NodeDefinition<Selected>
  ): node is Node & DeepReadonly<Selected> {
    if (this.node(node) !== node) {
      throw new DocumentValidationError(
        'Only owned snapshot nodes can be narrowed'
      )
    }

    if (
      ![...this.#validated].some(schema => schema.hasDefinition(definition))
    ) {
      throw new DocumentValidationError(
        'Node contract has not been validated: ' + definition.kind
      )
    }

    return node.kind === definition.kind
  }

  /** Reuse ownership while checking an independently selected node schema. */
  withSchema<Selected extends NodeVariant>(
    schema: DocumentSchema<Selected>,
    limits?: Readonly<DocumentLimits>
  ): Document<Selected> {
    if (limits !== undefined) {
      const bound = readDocumentLimits(limits)

      if (this.source.byteLength > bound.sourceBytes) {
        throw new DocumentValidationError('Document source byte limit', {
          path: '$.source',
          resource: 'source_bytes'
        })
      }

      if (this.nodeCount > bound.nodes) {
        throw new DocumentValidationError('Document node limit', {
          resource: 'nodes'
        })
      }

      if (this.#depth > bound.depth) {
        throw new DocumentValidationError('Document depth limit', {
          resource: 'depth'
        })
      }

      if (this.#payloadBytes > bound.payloadBytes) {
        throw new DocumentValidationError(
          'Document payload byte limit exceeded',
          { resource: 'payload_bytes' }
        )
      }
    }

    if (this.#validated.has(schema)) {
      return this as unknown as Document<Selected>
    }

    if (this.#validating) {
      throw new DocumentValidationError('Document validation is not reentrant')
    }

    for (const previous of this.#validated) schema.assertCompatible(previous)

    this.#validating = true

    try {
      schema.validate(this)
      this.#validated.add(schema)
    } finally {
      this.#validating = false
    }

    return this as unknown as Document<Selected>
  }

  *walk(
    nodes: readonly Node<Variant>[] = this.children,
    descend: (node: Node<Variant>) => boolean = () => true
  ): Generator<Node<Variant>> {
    for (const root of nodes) {
      const first = this.indexOf(root)
      const end = this.#records[first]!.end
      for (let id = first; id < end;) {
        const node = this.nodeAt(id)
        yield node
        id =
          node.children.length && !descend(node)
            ? this.#records[id]!.end
            : id + 1
      }
    }
  }
}
