import type { DecodedDocument } from './document/input.js'
import { type DocumentLimits, readDocumentLimits } from './document/limits.js'
import {
  type DocumentSnapshot,
  type Location,
  nodePathAt,
  positionAt,
  snapshotDocument
} from './document/snapshot.js'
import { DocumentValidationError } from './errors.js'
import { documentLimits } from './generated/limits.js'
import type { NodeDefinition } from './nodes.js'
import { DocumentSchema } from './schema.js'
import type { SourceText } from './source.js'
import type { SourceSyntax, SyntaxMarker } from './syntax.js'
import type { DeepReadonly, Node, NodeVariant } from './tree.js'

export type DocumentInput = DecodedDocument | Document

export interface DocumentOptions<Variant extends NodeVariant = NodeVariant> {
  schema?: DocumentSchema<Variant> | undefined
  limits?: Readonly<DocumentLimits> | undefined
}

/** Syntax records share ownership and traversal order with the document. */
export interface SyntaxDocument<
  Variant extends NodeVariant = NodeVariant,
  Facts = SourceSyntax,
  Marker = SyntaxMarker
> extends Document<Variant> {
  readonly detachedMarkers: readonly Marker[]
  syntaxFor(node: Node): Facts | undefined
}

export const ancestorsOf = Symbol('ancestorsOf')
export const siblingIndex = Symbol('siblingIndex')

const validating = new WeakSet<DocumentSnapshot>()

/** One schema's view of an immutable snapshot shared by all readers. */
export class Document<Variant extends NodeVariant = NodeVariant> {
  readonly children: readonly Node<Variant>[]
  readonly source: SourceText
  readonly #snapshot: DocumentSnapshot
  readonly #schema: DocumentSchema | undefined

  constructor(
    document: DocumentInput,
    options: DocumentOptions<Variant> & { schema: DocumentSchema<Variant> }
  )

  constructor(
    document: DecodedDocument,
    ...options: NodeVariant extends Variant
      ? [options?: Omit<DocumentOptions<Variant>, 'schema'>]
      : never
  )

  constructor(
    document: DocumentInput,
    { schema, limits }: DocumentOptions<Variant> = {}
  ) {
    let previous: DocumentSchema | undefined

    if (document instanceof Document) {
      if (limits !== undefined) document.#checkLimits(limits)

      previous = document.#schema
      this.#snapshot = document.#snapshot
    } else {
      this.#snapshot = snapshotDocument(document, limits ?? documentLimits)
    }

    if (validating.has(this.#snapshot)) {
      throw new DocumentValidationError('Document validation is not reentrant')
    }

    if (schema !== undefined) {
      validating.add(this.#snapshot)

      try {
        DocumentSchema.validateSnapshot(
          schema,
          this.#snapshot.records,
          previous
        )
      } finally {
        validating.delete(this.#snapshot)
      }
    }

    this.#schema = schema
    this.children = this.#snapshot.children as readonly Node<Variant>[]
    this.source = this.#snapshot.source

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
    return this.#indexOf(value)
  }

  #indexOf(value: Node): number {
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
    const { records } = this.#snapshot
    const id = this.indexOf(value)

    return Object.freeze({
      ...positionAt(records, id),
      path: nodePathAt(records, id)
    }) as Location<Variant>
  }

  [ancestorsOf](value: Node) {
    return positionAt(this.#snapshot.records, this.indexOf(value)).ancestors
  }

  [siblingIndex](value: Node) {
    return this.#snapshot.records[this.indexOf(value)]!.index
  }

  hasDefinition(definition: NodeDefinition): boolean {
    return this.#schema?.hasDefinition(definition) ?? false
  }

  /** Narrow owned, validated data without running its payload validator again. */
  matches<Selected extends NodeVariant>(
    node: Node,
    definition: NodeDefinition<Selected>
  ): node is Node & DeepReadonly<Selected> {
    if (this.#snapshot.records[this.#indexOf(node)]!.node !== node) {
      throw new DocumentValidationError(
        'Only owned snapshot nodes can be narrowed'
      )
    }

    if (!this.#schema?.hasDefinition(definition)) {
      throw new DocumentValidationError(
        'Node contract has not been validated: ' + definition.kind
      )
    }

    return node.kind === definition.kind
  }

  /** Reuse ownership while checking an independently selected node schema. */
  withSchema<Selected extends NodeVariant, Facts, Marker>(
    this: SyntaxDocument<Variant, Facts, Marker>,
    schema: DocumentSchema<Selected>,
    limits?: Readonly<DocumentLimits>
  ): SyntaxDocument<Selected, Facts, Marker>
  withSchema<Selected extends NodeVariant>(
    schema: DocumentSchema<Selected>,
    limits?: Readonly<DocumentLimits>
  ): Document<Selected>
  withSchema<Selected extends NodeVariant>(
    schema: DocumentSchema<Selected>,
    limits?: Readonly<DocumentLimits>
  ): Document<Selected> {
    if (schema === undefined) throw new TypeError('Expected a document schema')
    if (limits !== undefined) this.#checkLimits(limits)
    if (this.#schema === schema) return this as unknown as Document<Selected>

    if (hasSyntax(this)) return new SyntaxView(this, schema)

    return new Document(this, { schema })
  }

  #checkLimits(limits: Readonly<DocumentLimits>) {
    const bound = readDocumentLimits(limits)
    const { source, records, payloadBytes, depth } = this.#snapshot

    if (source.byteLength > bound.sourceBytes) {
      throw new DocumentValidationError('Document source byte limit', {
        path: '$.source',
        resource: 'source_bytes',
        limit: bound.sourceBytes,
        actual: source.byteLength
      })
    }

    if (records.length > bound.nodes) {
      throw new DocumentValidationError('Document node limit', {
        resource: 'nodes',
        limit: bound.nodes,
        actual: records.length
      })
    }

    if (depth > bound.depth) {
      throw new DocumentValidationError('Document depth limit', {
        resource: 'depth',
        limit: bound.depth,
        actual: depth
      })
    }

    if (payloadBytes > bound.payloadBytes) {
      throw new DocumentValidationError(
        'Document payload byte limit exceeded',
        {
          resource: 'payload_bytes',
          limit: bound.payloadBytes,
          actual: payloadBytes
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

export function hasSyntax(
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

  static ownerOf<Facts, Marker>(
    input: SyntaxDocument<NodeVariant, Facts, Marker>
  ): SyntaxDocument<NodeVariant, Facts, Marker> {
    return input instanceof SyntaxView ? input.#owner : input
  }

  constructor(
    input: SyntaxDocument<NodeVariant, Facts, Marker>,
    schema: DocumentSchema<V>
  ) {
    super(input, { schema })

    // Repeated validation should retain only the original syntax owner.
    this.#owner = SyntaxView.ownerOf(input)
  }

  get detachedMarkers() {
    return this.#owner.detachedMarkers
  }

  syntaxFor(node: Node) {
    return this.#owner.syntaxFor(node)
  }
}

/** Identify the runtime that supplied the syntax, even through schema views. */
export const syntaxOwner = SyntaxView.ownerOf
