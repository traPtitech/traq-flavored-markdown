import type { DecodedDocument, NodeInput } from './document/input.js'
import type { DocumentLimits } from './document/limits.js'
import {
  type DocumentSnapshot,
  type Location,
  checkSnapshotLimits,
  nodePathAt,
  positionAt
} from './document/snapshot.js'
import { DocumentValidationError } from './errors.js'
import { documentLimits } from './generated/limits.js'
import type { NodeDefinition } from './nodes.js'
import { DocumentSchema } from './schema.js'
import type { SourceText } from './source.js'
import type { SourceSyntax, SyntaxMarker } from './syntax.js'
import type { DeepReadonly, Node, NodeVariant } from './tree.js'

export interface DocumentOptions<Variant extends NodeVariant = NodeVariant> {
  readonly input: DecodedDocument
  readonly schema: DocumentSchema<Variant>
  readonly limits?: Readonly<DocumentLimits> | undefined
}

const construction = Symbol('document')

export const ancestorsOf = Symbol('ancestorsOf')
export const siblingIndex = Symbol('siblingIndex')

/** One schema's view of an immutable snapshot shared by all readers. */
export class Document<Variant extends NodeVariant = NodeVariant> {
  readonly children: readonly Node<Variant>[]
  readonly source: SourceText
  readonly #snapshot: DocumentSnapshot
  readonly #schema: DocumentSchema<Variant>

  constructor(
    key: typeof construction,
    snapshot: DocumentSnapshot,
    schema: DocumentSchema<Variant>
  ) {
    if (key !== construction) throw new TypeError('Use createDocument')

    this.#snapshot = snapshot
    this.#schema = schema
    this.children = snapshot.children as readonly Node<Variant>[]
    this.source = snapshot.source

    Object.freeze(this)
  }

  static isDocument(value: unknown): value is Document {
    return typeof value === 'object' && value !== null && #snapshot in value
  }

  /** Translate a codec input object to its immutable snapshot node. */
  resolveNode(input: NodeInput): Node<Variant> {
    return this.nodeAt(this.#lookup(input))
  }

  get nodeCount() {
    return this.#snapshot.records.length
  }

  #lookup(value: NodeInput): number {
    const id = this.#snapshot.ids.get(value)
    if (id === undefined) {
      throw new TypeError('Node does not belong to this document')
    }

    return id
  }

  indexOf(node: Node): number {
    const id = this.#lookup(node)
    if (this.#snapshot.records[id]!.node !== node) {
      throw new DocumentValidationError('Expected an owned snapshot node')
    }

    return id
  }

  nodeAt(id: number): Node<Variant> {
    const { records } = this.#snapshot
    if (!Number.isSafeInteger(id) || id < 0 || id >= records.length) {
      throw new RangeError('Node ID out of range')
    }

    return records[id]!.node as Node<Variant>
  }

  *childrenOf(parent?: Node): Generator<Node<Variant>> {
    if (parent === undefined) {
      yield* this.children
      return
    }

    yield* this.nodeAt(this.indexOf(parent)).children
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
    return this.#schema.hasDefinition(definition)
  }

  /** Narrow owned, validated data without running its payload validator again. */
  matches<Selected extends NodeVariant>(
    node: Node,
    definition: NodeDefinition<Selected>
  ): node is Node & DeepReadonly<Selected> {
    this.indexOf(node)

    if (!this.hasDefinition(definition)) {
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
    const sameSchema = this.#schema === schema
    const snapshot = sameSchema
      ? this.#snapshot
      : DocumentSchema.rebind(schema, this.#schema, this.#snapshot)
    if (limits !== undefined) checkSnapshotLimits(snapshot, limits)
    if (sameSchema) return this as unknown as Document<Selected>

    DocumentSchema.validateSnapshot(schema, snapshot, this.#schema)

    return this instanceof SyntaxDocument
      ? new SyntaxDocument(construction, snapshot, schema, this)
      : new Document(construction, snapshot, schema)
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

export const isDocument = Document.isDocument

function validatedSnapshot<V extends NodeVariant>({
  input,
  schema,
  limits
}: DocumentOptions<V>) {
  const snapshot = DocumentSchema.snapshot(
    schema,
    input,
    limits ?? documentLimits
  )
  DocumentSchema.validateSnapshot(schema, snapshot)

  return { snapshot, schema }
}

export function createDocument<V extends NodeVariant>(
  options: DocumentOptions<V>
): Document<V> {
  const { snapshot, schema } = validatedSnapshot(options)

  return new Document(construction, snapshot, schema)
}

interface SyntaxRecords<Facts, Marker> {
  readonly nodes: Iterable<Facts | null>
  readonly detached: Iterable<Marker>
}

interface SyntaxTable<Facts, Marker> {
  readonly provider: symbol
  readonly nodes: readonly (Facts | null)[]
  readonly detached: readonly Marker[]
}

/** All schema views share one syntax table indexed by snapshot node ID. */
export class SyntaxDocument<
  V extends NodeVariant = NodeVariant,
  Facts = SourceSyntax,
  Marker = SyntaxMarker
> extends Document<V> {
  readonly #syntax: SyntaxTable<Facts, Marker>

  constructor(
    key: typeof construction,
    snapshot: DocumentSnapshot,
    schema: DocumentSchema<V>,
    syntax:
      SyntaxTable<Facts, Marker> | SyntaxDocument<NodeVariant, Facts, Marker>
  ) {
    super(key, snapshot, schema)
    this.#syntax = syntax instanceof SyntaxDocument ? syntax.#syntax : syntax
  }

  static hasSyntax(
    document: Document
  ): document is SyntaxDocument<NodeVariant, unknown, unknown> {
    return #syntax in document
  }

  static suppliedBy(document: Document, provider: symbol) {
    return #syntax in document && document.#syntax.provider === provider
  }

  get detachedMarkers() {
    return this.#syntax.detached
  }

  syntaxFor(node: Node): Facts | undefined {
    return this.#syntax.nodes[this.indexOf(node)] ?? undefined
  }
}

export const hasSyntax = SyntaxDocument.hasSyntax

// Frozen arrays may still expose live accessors. Capture their entries once per snapshot.
function ownRecords<T>(records: Iterable<T>): readonly T[] {
  return Object.freeze(Array.from(records))
}

/** The provider owns the tables. The codec supplies validated, immutable entries. */
export function createSyntaxProvider<
  Facts = SourceSyntax,
  Marker = SyntaxMarker
>() {
  const provider = Symbol('syntax provider')

  return Object.freeze({
    create<V extends NodeVariant>(
      options: DocumentOptions<V>,
      decode: (
        source: SourceText,
        nodeCount: number
      ) => SyntaxRecords<Facts, Marker>
    ): SyntaxDocument<V, Facts, Marker> {
      const { snapshot, schema } = validatedSnapshot(options)
      const count = snapshot.records.length
      const records = decode(snapshot.source, count)
      const nodes = ownRecords(records.nodes)
      if (nodes.length !== count) {
        throw new DocumentValidationError(
          'Syntax record count differs from node count'
        )
      }

      return new SyntaxDocument(construction, snapshot, schema, {
        provider,
        nodes,
        detached: ownRecords(records.detached)
      })
    },

    owns<V extends NodeVariant>(
      document: Document<V>
    ): document is SyntaxDocument<V, Facts, Marker> {
      return SyntaxDocument.suppliedBy(document, provider)
    }
  })
}
