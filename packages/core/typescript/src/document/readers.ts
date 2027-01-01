import { DocumentValidationError } from '../errors.js'
import {
  type DecodedDocument,
  FlatInput,
  documentField,
  isCodecTable,
  plainRecord
} from './input.js'

export interface InputSpan {
  readonly start: unknown
  readonly end: unknown
}

interface InputNode {
  readonly identity: object
  readonly kind: unknown
  readonly span: InputSpan
  readonly data: unknown
  readonly children: SiblingReader | undefined
}

function externalNode(
  node: Record<string, unknown>,
  path: string,
  children: SiblingReader | undefined
): InputNode {
  const kind = documentField(node, 'kind', path)
  const span = documentField(node, 'span', path)

  if (!Object.hasOwn(node, 'data') || !span) {
    throw new DocumentValidationError('Invalid document node', { path })
  }

  const spanPath = path + '.span'
  plainRecord(span, spanPath, ['start', 'end'])

  return {
    identity: node,
    kind,
    span: {
      start: documentField(span, 'start', spanPath),
      end: documentField(span, 'end', spanPath)
    },
    data: documentField(node, 'data', path),
    children
  }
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
      return externalNode(
        node,
        path,
        children === undefined ? undefined : treeReader(children, path)
      )
    }
  }
}

function readFlatRow(records: readonly unknown[], id: number, path: string) {
  if (isCodecTable(records)) {
    const { parent, end, node } = records[id]!
    return { parent, end, node, owned: true as const }
  }

  const row = documentField(records, String(id), '$.records')
  plainRecord(row, path, ['parent', 'end', 'node'])

  const node = documentField(row, 'node', path)
  plainRecord(node, path, ['kind', 'span', 'data'])

  return {
    parent: documentField(row, 'parent', path),
    end: documentField(row, 'end', path),
    node,
    owned: false as const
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

      const row = readFlatRow(records, id, path)
      const subtreeEnd = row.end

      if (
        row.parent !== parent ||
        typeof subtreeEnd !== 'number' ||
        !Number.isSafeInteger(subtreeEnd) ||
        subtreeEnd <= id ||
        subtreeEnd > end
      ) {
        throw new DocumentValidationError('Invalid flat subtree', { path })
      }

      const children =
        subtreeEnd > id + 1 ? flatReader(records, subtreeEnd, 0) : undefined
      if (!row.owned) return externalNode(row.node, path, children)

      const { kind, span, data } = row.node
      return { identity: row.node, kind, span, data, children }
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
