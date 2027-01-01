import { type FixedStrings, fixedStrings } from './checks.js'
import type { DecodedDocument } from './document/input.js'
import type { DocumentLimits } from './document/limits.js'
import {
  type DocumentSnapshot,
  type SnapshotRecord,
  nodePathAt,
  snapshotDocument,
  snapshotForSchema
} from './document/snapshot.js'
import { DocumentValidationError } from './errors.js'
import {
  type NodeDefinition,
  defineNode,
  isOwnedDefinition,
  sameNodeStructure,
  validateStructure
} from './nodes.js'
import type { DeepReadonly, NodeVariant } from './tree.js'

const validating = new WeakSet<DocumentSnapshot['records']>()

interface SchemaOptions<Definition extends NodeDefinition> {
  readonly definitions: Iterable<Definition>
}

type VariantOf<D> = D extends NodeDefinition<infer Variant> ? Variant : never

export function createDocumentSchema<Definition extends NodeDefinition>(
  options: SchemaOptions<Definition>
): DocumentSchema<VariantOf<Definition>>
export function createDocumentSchema<Variant extends NodeVariant = never>(
  options?: Partial<SchemaOptions<NodeDefinition<Variant>>>
): DocumentSchema<Variant>
export function createDocumentSchema({
  definitions
}: Partial<SchemaOptions<NodeDefinition>> = {}): DocumentSchema {
  return new DocumentSchema(definitions)
}

function captureDefinition(input: NodeDefinition): NodeDefinition {
  if (isOwnedDefinition(input)) return input

  const { kind, validateData, structure } = input
  if (typeof validateData !== 'function') {
    throw new TypeError('Expected a node data validator')
  }

  return defineNode({ kind, data: validateData, structure })
}

/** Immutable node contracts, selected independently from render handlers. */
export class DocumentSchema<Variant extends NodeVariant = NodeVariant> {
  readonly #definitions: ReadonlyMap<string, NodeDefinition>
  readonly #fixedByKind = new Map<string, FixedStrings>()
  #unknown: 'preserve' | 'reject' = 'reject'

  constructor(definitions: Iterable<NodeDefinition<Variant>> = []) {
    const contracts = new Map<string, NodeDefinition>()

    for (const input of definitions) {
      const definition = captureDefinition(input)

      const previous = contracts.get(definition.kind)
      if (previous && previous !== definition) {
        throw new DocumentValidationError(
          'Duplicate node contract: ' + definition.kind
        )
      }

      contracts.set(definition.kind, definition)

      const rule = fixedStrings(definition.validateData)
      if (rule) this.#fixedByKind.set(definition.kind, rule)
    }

    this.#definitions = contracts
    Object.freeze(this)
  }

  has(kind: string): boolean {
    return this.#definitions.has(kind)
  }

  hasDefinition(definition: NodeDefinition): boolean {
    return this.#definitions.get(definition.kind) === definition
  }

  /** Payload guard for external nodes; owned documents use their preserved union. */
  isKnownNode<T extends NodeVariant>(
    node: T
  ): node is T & DeepReadonly<Variant> {
    return this.#definitions.get(node.kind)?.validateData(node.data) ?? false
  }

  /** Add application contracts without changing the original schema. */
  extend<Definition extends NodeDefinition>({
    definitions
  }: SchemaOptions<Definition>): DocumentSchema<
    Variant | VariantOf<Definition>
  > {
    const extended = new DocumentSchema<Variant | VariantOf<Definition>>([
      ...this.#definitions.values(),
      ...definitions
    ] as NodeDefinition<Variant | VariantOf<Definition>>[])

    extended.#unknown = this.#unknown
    return extended
  }

  /** Preserve opaque application nodes while still checking every known contract. */
  withUnknownNodes(): DocumentSchema<NodeVariant> {
    const open = new DocumentSchema(this.#definitions.values())
    open.#unknown = 'preserve'
    return open
  }

  #assertCompatible(other: DocumentSchema): void {
    for (const [kind, definition] of this.#definitions) {
      const previous = other.#definitions.get(kind)
      if (
        previous &&
        !sameNodeStructure(previous.structure, definition.structure)
      ) {
        throw new DocumentValidationError('Conflicting node structure: ' + kind)
      }
    }
  }

  static snapshot(
    schema: DocumentSchema,
    input: DecodedDocument,
    limits: Readonly<DocumentLimits>
  ) {
    return snapshotDocument(input, limits, schema.#fixedByKind)
  }

  static rebind(
    schema: DocumentSchema,
    previous: DocumentSchema,
    snapshot: DocumentSnapshot
  ) {
    const rules = schema.#fixedByKind
    const prior = previous.#fixedByKind

    if (rules.size === prior.size) {
      for (const [kind, rule] of rules) {
        if (prior.get(kind) !== rule) return snapshotForSchema(snapshot, rules)
      }

      return snapshot
    }

    return snapshotForSchema(snapshot, rules)
  }

  static validateSnapshot(
    schema: DocumentSchema,
    snapshot: DocumentSnapshot,
    previous?: DocumentSchema
  ): void {
    if (validating.has(snapshot.records)) {
      throw new DocumentValidationError('Document validation is not reentrant')
    }

    validating.add(snapshot.records)

    try {
      if (previous) schema.#assertCompatible(previous)
      schema.#validateRecords(
        snapshot.records,
        previous && previous.#definitions
      )
    } finally {
      validating.delete(snapshot.records)
    }
  }

  #validateRecords(
    records: readonly SnapshotRecord[],
    validated?: ReadonlyMap<string, NodeDefinition>
  ) {
    const definitions = this.#definitions

    for (let id = 0; id < records.length; id++) {
      const { node, parent } = records[id]!
      const definition = definitions.get(node.kind)

      if (!definition) {
        if (this.#unknown === 'reject') {
          throw new DocumentValidationError('Unknown node kind: ' + node.kind, {
            path: nodePathAt(records, id),
            span: node.span
          })
        }

        continue
      }

      try {
        // The payload is immutable, but child roles and allowed parents depend on the active schema.
        if (
          validated?.get(node.kind) !== definition &&
          !definition.validateData(node.data)
        ) {
          throw new DocumentValidationError(
            'Invalid node payload: ' + node.kind,
            {
              path: nodePathAt(records, id) + '.data',
              span: node.span
            }
          )
        }

        validateStructure(
          node,
          parent < 0 ? undefined : records[parent]!.node.kind,
          definition.structure,
          definitions
        )
      } catch (cause) {
        if (cause instanceof DocumentValidationError) throw cause

        throw new DocumentValidationError(
          cause instanceof Error
            ? cause.message
            : 'Invalid node structure: ' + node.kind,
          { path: nodePathAt(records, id), span: node.span, cause }
        )
      }
    }
  }
}
