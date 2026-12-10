import type { Node } from '@tiptap/pm/model'

export function readReferenceAttrs<R>(node: Node) {
  const reference: unknown = node.attrs['reference']
  const source: unknown = node.attrs['source']

  if (source !== null && source !== undefined && typeof source !== 'string') {
    throw new TypeError('Invalid reference source')
  }

  // The editor's typed parts supply the opaque reference value.
  return {
    reference: reference as R,
    ...(typeof source === 'string' ? { originalSource: source } : {})
  }
}
