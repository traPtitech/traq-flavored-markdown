import * as commonmark from '@traq-flavored-markdown/plugin-commonmark/nodes'
import * as extensions from '@traq-flavored-markdown/plugin-extensions/nodes'
import * as traq from '@traq-flavored-markdown/plugin-traq/nodes'
import {
  type Node as AstNode,
  createDocumentSchema
} from '@traq-flavored-markdown/core'

export type NodeVariant =
  commonmark.NodeVariant | extensions.NodeVariant | traq.NodeVariant

export type Node = AstNode<NodeVariant>

export const definitions = Object.freeze({
  ...commonmark.definitions,
  ...extensions.definitions,
  ...traq.definitions
})

export const names = Object.freeze({
  ...commonmark.names,
  ...extensions.names,
  ...traq.names
})

export const schema = createDocumentSchema<NodeVariant>({
  definitions: Object.values(definitions)
})
