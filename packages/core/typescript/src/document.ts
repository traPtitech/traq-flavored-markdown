import type { DeepReadonly, Node, NodeVariant } from './ast.js'
import {
  type FlatInput,
  type Location,
  readDocumentLimits,
  snapshotDocument
} from './document/snapshot.js'
import { DocumentValidationError } from './errors.js'
import { documentLimits } from './generated/limits.js'
import type { NodeDefinition } from './nodes.js'
import type { DocumentSchema } from './schema.js'
import type { SourceText } from './source.js'
import type { DocumentInput, DocumentTree } from './spi.js'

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

/** Syntax records share ownership and traversal order with the document. */
export interface SyntaxDocument<
  Variant extends NodeVariant,
  Facts,
  Marker
> extends Document<Variant> {
  readonly detachedMarkers: readonly Marker[]
  syntaxFor(node: Node): Facts | undefined
}

export const validateSnapshot = Symbol('validateSnapshot')
export const selectSchema = Symbol('selectSchema')
export const assertCompatible = Symbol('assertCompatible')

const validating = new WeakSet<ReturnType<typeof snapshotDocument>>()

/** One schema's view of an immutable snapshot shared by all readers. */
export class Document<Variant extends NodeVariant = NodeVariant> {
  readonly children: readonly Node<Variant>[]
  readonly source: SourceText
  readonly #snapshot: ReturnType<typeof snapshotDocument>
  readonly #schema: DocumentSchema | undefined

  constructor(
    document: DocumentInput,
    options: DocumentOptions<Variant> & { schema: DocumentSchema<Variant> }
  )

  constructor(
    document: DocumentTree | FlatInput,
    ...options: NodeVariant extends Variant
      ? [options?: Omit<DocumentOptions<Variant>, 'schema'>]
      : never
  )

  constructor(
    document: DocumentInput,
    { schema, limits }: DocumentOptions<Variant> = {}
  ) {
    this.#schema = schema

    if (document instanceof Document) {
      if (limits !== undefined) document.#checkLimits(limits)
      if (document.#schema) schema?.[assertCompatible](document.#schema)

      this.#snapshot = document.#snapshot
    } else {
      this.#snapshot = snapshotDocument(document, limits ?? documentLimits)
    }

    this.children = this.#snapshot
      .children as unknown as readonly Node<Variant>[]
    this.source = this.#snapshot.source

    if (validating.has(this.#snapshot)) {
      throw new DocumentValidationError('Document validation is not reentrant')
    }

    validating.add(this.#snapshot)

    try {
      schema?.[validateSnapshot](this)
    } finally {
      validating.delete(this.#snapshot)
    }

    Object.freeze(this)
  }

  /** Resolve either a caller node or a snapshot node; external nodes are rejected. */
  node(value: Node): Node<Variant> {
    return this.nodeAt(this.indexOf(value))
  }

  get nodeCount() {
    return this.#snapshot.records.length
  }

  indexOf(value: Node): number {
    const id = this.#snapshot.ids.get(value)
    if (id === undefined) {
      throw new TypeError('Node does not belong to this document')
    }

    return id
  }

  nodeAt(id: number): Node<Variant> {
    const record = this.#snapshot.records[id]
    if (!Number.isSafeInteger(id) || !record) {
      throw new RangeError('Node ID out of range')
    }
    return record.node as Node<Variant>
  }

  *childrenOf(parent?: Node): Generator<Node<Variant>> {
    const first = parent ? this.indexOf(parent) + 1 : 0
    const end = parent ? this.subtreeEnd(parent) : this.nodeCount
    for (let id = first; id < end; id = this.#snapshot.records[id]!.end) {
      yield this.nodeAt(id)
    }
  }

  parentOf(node: Node) {
    const parent = this.#snapshot.records[this.indexOf(node)]!.parent
    return parent < 0 ? undefined : this.nodeAt(parent)
  }

  subtreeEnd(node: Node) {
    return this.#snapshot.records[this.indexOf(node)]!.end
  }

  previousSiblingOf(node: Node) {
    const row = this.#snapshot.records[this.indexOf(node)]!
    const siblings =
      row.parent < 0 ? this.children : this.nodeAt(row.parent).children
    return siblings[row.index - 1]
  }

  nextSiblingOf(node: Node) {
    const row = this.#snapshot.records[this.indexOf(node)]!
    return this.#snapshot.records[row.end]?.parent === row.parent
      ? this.nodeAt(row.end)
      : undefined
  }

  location(value: Node): Location<Variant> {
    const row = this.#snapshot.records[this.indexOf(value)]!
    const ancestors: Node<Variant>[] = []
    let path = '.children[' + row.index + ']'

    for (
      let id = row.parent;
      id >= 0;
      id = this.#snapshot.records[id]!.parent
    ) {
      ancestors.push(this.nodeAt(id))
      path = '.children[' + this.#snapshot.records[id]!.index + ']' + path
    }

    return Object.freeze({
      ancestors: Object.freeze(ancestors.reverse()),
      index: row.index,
      path: '$' + path
    })
  }

  hasDefinition(definition: NodeDefinition): boolean {
    return this.#schema?.hasDefinition(definition) ?? false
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

    if (!this.hasDefinition(definition)) {
      throw new DocumentValidationError(
        'Node contract has not been validated: ' + definition.kind
      )
    }

    return node.kind === definition.kind
  }

  /** Reuse ownership while checking an independently selected node schema. */
  [selectSchema]<Selected extends NodeVariant>(
    schema: DocumentSchema<Selected>,
    limits?: Readonly<DocumentLimits>
  ): Document<Selected> {
    if (limits !== undefined) this.#checkLimits(limits)
    if (this.#schema === schema) return this as unknown as Document<Selected>

    if (hasSyntax(this)) return new SyntaxView(this, schema)

    return new Document(this, { schema })
  }

  #checkLimits(limits: Readonly<DocumentLimits>) {
    const bound = readDocumentLimits(limits)

    if (this.source.byteLength > bound.sourceBytes) {
      throw new DocumentValidationError('Document source byte limit', {
        path: '$.source',
        resource: 'source_bytes',
        limit: bound.sourceBytes,
        actual: this.source.byteLength
      })
    }

    if (this.nodeCount > bound.nodes) {
      throw new DocumentValidationError('Document node limit', {
        resource: 'nodes',
        limit: bound.nodes,
        actual: this.nodeCount
      })
    }

    if (this.#snapshot.depth > bound.depth) {
      throw new DocumentValidationError('Document depth limit', {
        resource: 'depth',
        limit: bound.depth,
        actual: this.#snapshot.depth
      })
    }

    if (this.#snapshot.payloadBytes > bound.payloadBytes) {
      throw new DocumentValidationError(
        'Document payload byte limit exceeded',
        {
          resource: 'payload_bytes',
          limit: bound.payloadBytes,
          actual: this.#snapshot.payloadBytes
        }
      )
    }
  }

  *walk(
    nodes: readonly Node<Variant>[] = this.children,
    descend: (node: Node<Variant>) => boolean = () => true
  ): Generator<Node<Variant>> {
    for (const root of nodes) {
      const first = this.indexOf(root)
      const end = this.#snapshot.records[first]!.end
      for (let id = first; id < end;) {
        const node = this.nodeAt(id)
        yield node
        id =
          node.children.length && !descend(node)
            ? this.#snapshot.records[id]!.end
            : id + 1
      }
    }
  }
}

function hasSyntax(
  document: Document
): document is SyntaxDocument<NodeVariant, unknown, unknown> {
  return (
    'syntaxFor' in document &&
    typeof document.syntaxFor === 'function' &&
    'detachedMarkers' in document
  )
}

class SyntaxView<V extends NodeVariant, Facts, Marker>
  extends Document<V>
  implements SyntaxDocument<V, Facts, Marker>
{
  readonly #owner: SyntaxDocument<NodeVariant, Facts, Marker>

  constructor(
    input: SyntaxDocument<NodeVariant, Facts, Marker>,
    schema: DocumentSchema<V>
  ) {
    super(input, { schema })

    // Repeated validation should retain only the original syntax owner.
    this.#owner = input instanceof SyntaxView ? input.#owner : input
  }

  get detachedMarkers() {
    return this.#owner.detachedMarkers
  }

  syntaxFor(node: Node) {
    return this.#owner.syntaxFor(node)
  }
}
