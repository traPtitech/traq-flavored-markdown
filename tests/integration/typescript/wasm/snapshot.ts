import type { Document, Node } from '@traq-flavored-markdown/core'

/** Shared fixtures omit empty child lists and store the original source as text. */
export function snapshot(document: Document) {
  function visit({ kind, span, data, children }: Node): unknown {
    return {
      kind,
      span,
      data,
      ...(children.length ? { children: children.map(visit) } : {})
    }
  }

  return {
    source: document.source.text,
    children: document.children.map(visit)
  }
}
