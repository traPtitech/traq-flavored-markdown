import { DocumentSchema } from '@traq-flavored-markdown/core'
import {
  type NodeVariant as CommonmarkNode,
  definitions as commonmark
} from '@traq-flavored-markdown/plugin-commonmark/nodes'
import {
  type NodeVariant as ExtensionNode,
  schema as extensionSchema,
  definitions as extensions
} from '@traq-flavored-markdown/plugin-extensions/nodes'
import {
  type NodeVariant as TraqNode,
  definitions as traq
} from '@traq-flavored-markdown/plugin-traq/nodes'
import { createTraqRuntime } from '@traq-flavored-markdown/runtime-traq/processing'

const nodes = { ...commonmark, ...extensions, ...traq }
const schema = new DocumentSchema<CommonmarkNode | ExtensionNode | TraqNode>(
  Object.values(nodes)
).withAliasesFrom(extensionSchema)

export async function loadRuntime() {
  const url = new URL(
    import.meta.resolve('@traq-flavored-markdown/runtime-traq/parser.wasm')
  )

  return createTraqRuntime(await Bun.file(url).bytes(), schema)
}
