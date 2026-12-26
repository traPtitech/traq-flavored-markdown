import type { Node } from '@tiptap/pm/model'

// Keep arbitrary errors, including cycles, out of ProseMirror's attribute comparisons.
export class DeferredReferences {
  readonly #cause: unknown

  constructor(cause: unknown) {
    this.#cause = cause
    Object.freeze(this)
  }

  get cause() {
    return this.#cause
  }
}

// ProseMirror compares enumerable attributes recursively. Only the codec's
// spelling participates in that comparison, even for cyclic or private data.
export class StoredReference<R> {
  readonly #value: R

  constructor(
    readonly source: string,
    value: R
  ) {
    this.#value = value
  }

  get value(): R {
    return this.#value
  }
}

export function readReferenceAttrs<R>(node: Node) {
  const reference: unknown = node.attrs['reference']
  if (!(reference instanceof StoredReference)) {
    throw new TypeError('Invalid reference')
  }

  return {
    reference: reference.value as R,
    originalSource: reference.source
  }
}
