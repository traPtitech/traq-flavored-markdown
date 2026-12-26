import { DocumentValidationError } from '../errors.js'
import {
  type DecodedDocument,
  FlatInput,
  documentField,
  plainRecord
} from './input.js'

interface InputNode {
  readonly node: Record<string, unknown>
  readonly children: SiblingReader | undefined
}

export interface SiblingReader {
  /** Trees reserve each sibling array. Flat input reserves its entire table at the root. */
  readonly reservation: number
  read(
    path: string,
    index: number,
    id: number,
    parent: number
  ): InputNode | undefined
}

function treeReader(
  nodes: unknown,
  parentPath: string
): SiblingReader | undefined {
  const childrenPath = parentPath + '.children'

  if (!Array.isArray(nodes)) {
    throw new DocumentValidationError('Invalid document children', {
      path: childrenPath
    })
  }

  const length = nodes.length
  if (length === 0) return undefined

  return {
    reservation: length,

    read(path, index) {
      if (index === length) return undefined

      const node = documentField(nodes, String(index), childrenPath)
      plainRecord(node, path, ['kind', 'span', 'data', 'children'])

      const children = documentField(node, 'children', path)
      return {
        node,
        children:
          children === undefined ? undefined : treeReader(children, path)
      }
    }
  }
}

function flatReader(
  records: readonly unknown[],
  end: number,
  reservation: number
): SiblingReader {
  return {
    reservation,

    read(path, _index, id, parent) {
      if (id === end) return undefined

      const row = documentField(records, String(id), '$.records')
      plainRecord(row, path, ['parent', 'end', 'node'])
      const subtreeEnd = documentField(row, 'end', path)

      if (
        documentField(row, 'parent', path) !== parent ||
        typeof subtreeEnd !== 'number' ||
        !Number.isSafeInteger(subtreeEnd) ||
        subtreeEnd <= id ||
        subtreeEnd > end
      ) {
        throw new DocumentValidationError('Invalid flat subtree', { path })
      }

      const node = documentField(row, 'node', path)
      plainRecord(node, path, ['kind', 'span', 'data'])

      return {
        node,
        children:
          subtreeEnd > id + 1 ? flatReader(records, subtreeEnd, 0) : undefined
      }
    }
  }
}

export function readDocumentInput(document: DecodedDocument) {
  if (!(document instanceof FlatInput)) {
    plainRecord(document, '$', ['source', 'children'])
  }

  const source = documentField(document, 'source')
  if (typeof source !== 'string') {
    throw new DocumentValidationError('Invalid document source', {
      path: '$.source'
    })
  }

  if (document instanceof FlatInput) {
    const records = documentField(document, 'records')
    if (!Array.isArray(records)) {
      throw new DocumentValidationError('Invalid flat records')
    }

    const length = records.length
    return {
      source,
      roots: length ? flatReader(records, length, length) : undefined
    }
  }

  return { source, roots: treeReader(documentField(document, 'children'), '$') }
}
