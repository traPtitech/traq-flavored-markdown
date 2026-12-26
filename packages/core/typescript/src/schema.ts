import type { Document, SyntaxDocument } from './document.js'
import { type SnapshotRecord, locationAt } from './document/snapshot.js'
import { DocumentValidationError } from './errors.js'
import {
  type NodeDefinition,
  defineNode,
  isOwnedDefinition,
  validateStructure
} from './nodes.js'
import type { DeepReadonly, NodeVariant } from './tree.js'

export const selectSchema = Symbol('selectSchema')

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

/** Immutable node contracts, selected independently from render handlers. */
export class DocumentSchema<Variant extends NodeVariant = NodeVariant> {
  readonly #definitions: ReadonlyMap<string, NodeDefinition>
  #unknown: 'preserve' | 'reject' = 'reject'

  constructor(definitions: Iterable<NodeDefinition<Variant>> = []) {
    const contracts = new Map<string, NodeDefinition>()

    for (const input of definitions) {
      const definition = isOwnedDefinition(input)
        ? input
        : defineNode({
            kind: input.kind,
            data: input.validateData.bind(input),
            structure: input.structure
          })

      const previous = contracts.get(definition.kind)
      if (previous && previous !== definition) {
        throw new DocumentValidationError(
          'Duplicate node contract: ' + definition.kind
        )
      }

      contracts.set(definition.kind, definition)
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
        JSON.stringify(previous.structure) !==
          JSON.stringify(definition.structure)
      ) {
        throw new DocumentValidationError('Conflicting node structure: ' + kind)
      }
    }
  }

  /** Return a view whose available definitions belong to this schema. */
  validate<Facts, Marker>(
    document: SyntaxDocument<NodeVariant, Facts, Marker>
  ): SyntaxDocument<Variant, Facts, Marker>
  validate(document: Document): Document<Variant>
  validate(document: Document): Document<Variant> {
    return document[selectSchema](this)
  }

  static validateSnapshot(
    schema: DocumentSchema,
    records: readonly SnapshotRecord[],
    previous?: DocumentSchema
  ): void {
    const definitions = schema.#definitions
    if (previous) schema.#assertCompatible(previous)

    for (let id = 0; id < records.length; id++) {
      const { node, parent } = records[id]!
      const definition = definitions.get(node.kind)

      if (!definition) {
        if (schema.#unknown === 'reject') {
          throw new DocumentValidationError('Unknown node kind: ' + node.kind, {
            path: locationAt(records, id).path,
            span: node.span
          })
        }

        continue
      }

      try {
        if (!definition.validateData(node.data)) {
          throw new DocumentValidationError(
            'Invalid node payload: ' + node.kind,
            {
              path: locationAt(records, id).path + '.data',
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
          { path: locationAt(records, id).path, span: node.span, cause }
        )
      }
    }
  }
}
