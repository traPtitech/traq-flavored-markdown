# Markdown core

The grammar-independent foundation of the engine. It contains no CommonMark or
traP syntax, node types, or presets.

| Crate                                                  | Purpose                                                  |
| ------------------------------------------------------ | -------------------------------------------------------- |
| `markdown-ast`                                         | Typed AST, source text, and UTF-8 spans                  |
| `markdown-definitions` / `markdown-definitions-derive` | Shared declarations and node-type metadata               |
| `markdown-parser`                                      | Rule execution, source mapping, and resource limits      |
| [`markdown-output`](crates/output/README.md)           | Typed output plans for parsing and document processing   |
| `markdown-grammar`                                     | Plugin selection and rule ordering                       |
| `markdown-renderer`                                    | Typed AST rendering framework                            |
| `markdown-extractor`                                   | Typed AST extraction framework                           |
| `markdown-codec`                                       | JSON encoding and decoding for registered node contracts |

Each crate documents its own API.

## Package boundaries

Core does not depend on extensions. It provides the layers used by:

- the CommonMark plugin, which implements CommonMark;
- the extensions plugin, which implements math, tables, and other optional syntax;
- the traQ plugin, which implements traP extensions;
- the SDK, which provides host bindings and grammar configuration.

Parsers, renderers, and extractors share native ASTs without depending on the
codec. The AST crate itself uses only the standard library, so applications that
only inspect ASTs do not need parser, renderer, or serialization dependencies.

## Kotlin Multiplatform

Use `jp.traq.markdown:core` in `commonMain` for the generic document model,
source editing and schema validation. It depends only on the Kotlin standard
library. Define your own payloads with `Payload` and register them with
`DocumentSchema` and `jp.traq.markdown.core.schema.nodeDefinition`.

Each plugin supplies its payloads and schema in a separate module. The
example below uses `implementation("jp.traq.markdown:plugin-commonmark")`,
which includes Core. Combine schemas with `+` or depend on
`jp.traq.markdown:profile-traq` for the [traQ schema](../profiles/traq/README.md).
All these modules work without a native library.

```kotlin
import jp.traq.markdown.core.*
import jp.traq.markdown.plugins.commonmark.Text
import jp.traq.markdown.plugins.commonmark.node
import jp.traq.markdown.plugins.commonmark.schema

fun textDocument(value: String): Document {
    val source = SourceText(value)
    return schema.buildDocument(source) {
        node(Span(0, source.byteLength), Text(value))
    }
}
```

`buildDocument` builds a tree directly. Import a plugin's `node` extensions to
select the kind from the payload type. Only containers accept a child block.
For custom kinds use `node(kind, span, payload)` and an optional child block.
The builder validates UTF-8 spans, payload types, child rules and limits.

Each document owns a read-only tree. Both `document.children` and
`node.children` return the same list on repeated access. Retaining a node
keeps its subtree alive without retaining the source or ancestors.

Use `document.walk()` for visits with the parent, sibling index and depth.
Navigate with `document.parentOf(node)` or `document.nextSiblingOf(node)`.
Use `document.indexOf(node)` for the zero-based preorder position in this
snapshot. All three operations take constant time and reject nodes from other
documents. Positions can change after reparsing.
Use `document.nodeCount` for the total number of nodes.

Read a detached payload with `node.payload`. Use `node.payloadAs<Text>()`
to return null on a type mismatch or `node.requirePayload<Text>()` to throw
`ValidationError`. Error paths use the shared contract's `data` field.
Core reconstructs handwritten records and copies nested lists when building
and reading a snapshot. Generated records with immutable fields reuse the
stored value.

`Span` uses half-open UTF-8 byte ranges. `document.slice(span)` returns the
original Markdown. `SourceText.byteOffset` and `utf16Offset` convert between
Kotlin string indices and byte boundaries. `replace` takes ordered, disjoint
edits in the original coordinates. Parse the resulting source to recompute
spans and payloads, as in the [source editing example](../../examples/traq/kotlin/src/commonMain/kotlin/06_edit_source.kt).

Catch `ValidationError` to inspect `code`, `path` and the available `nodePath`
and `span`. A resource failure carries `resource`, `limit` and, when measured,
`actual`. The shared limits are available in `documentLimits`.

Codecs that inspect schema fields or construct records from untyped values
must opt in to `jp.traq.markdown.core.schema.SchemaIntrospectionApi`.
Defining nodes and using typed field keys require no opt-in.

### Define a Kotlin node

Declare the fields and constructor of each payload in the node schema. The bundled plugins generate
these declarations from the Rust contracts. A custom plugin can write them
directly.

```kotlin
import jp.traq.markdown.core.*
import jp.traq.markdown.core.schema.*

data class Badge(val label: String) : Payload

val badge = nodeDefinition<Badge>(
    role = "inline",
    children = Children.Leaf,
    payload = record(Badge::label, StringShape, ::Badge),
)
val badges = DocumentSchema(mapOf("app.badge" to badge))
```

Core validates Unicode and counts UTF-8 bytes across the entire document.
Use `singleton(MyObject)` for a fieldless object. For multiple fields, use
typed keys to connect each property to its constructor argument. Use
`NullableShape` for optional values, `Enumeration` for enum constants and
`Choice` for the branches of a sealed type. Each variant must match its
registered runtime class exactly. Only registered enum values are
valid. `IntShape` accepts zero through `Int.MAX_VALUE`, `LongShape` accepts
zero through `0xffffffffL`, and `DoubleShape` requires finite values. These
constraints apply when the builder snapshots a payload.

```kotlin
data class Tags(val names: List<String>, val visible: Boolean) : Payload

val tags = nodeDefinition<Tags>(
    role = "inline",
    children = Children.Leaf,
    payload = record<Tags> {
        val names = field(Tags::names, ListShape(StringShape))
        val visible = field(Tags::visible, BooleanShape)
        construct { Tags(it[names], it[visible]) }
    },
)
```

By default, `field(Tags::names, shape)` uses the Kotlin property name.
Use `field("names", Tags::labels, shape)` to preserve the schema name
after renaming a property. Generated schemas always provide explicit names.

Kotlin counts one unit per list element plus the contents of nested fields.
Handwritten schemas must declare every field and construct independent
records from the supplied values. Use `singleton` only for immutable objects.
Use `record<T>(immutable = true)` or `immutableRecord` only for types with
immutable properties. Nested records and lists still follow their own copy
rules. The SDK uses the same declarations to read and write
typed payloads.

## TypeScript and Go

`@traq-flavored-markdown/core` exports read-only `Document` and `Node` types.
A document owns its source text, payloads, and traversal indexes. Its nodes remain
usable after the parser is released. Leaves expose an empty `children` array.

- `document.children` contains the roots. `document.walk()` visits nodes in preorder.
- `document.indexOf(node)`, `nodeAt(index)`, `parentOf(node)`, `previousSiblingOf(node)`
  and `nextSiblingOf(node)` require a node from the same snapshot.
- `document.resolveNode(input)` maps an original codec input to its owned node.
  Use that node for navigation, rendering, payload narrowing and syntax lookup.
  Schema views share nodes. Decoding the same tree again creates new identities.
- `document.source.slice(span)` reads a half-open range of UTF-8 bytes.
  `utf16Range(span)` and `byteSpan(range)` translate boundaries for string editing.
- `document.source.replace(edits)` reports a `SourceEditError` with the edit
  index and byte span for invalid ranges, ordering or replacement text.
- `document.matches(node, definition)` narrows the selected node while its descendants
  retain their own payload types.

Use a schema to validate a parsed document against the application's node definitions.

```ts
import { createDocumentSchema, defineNode } from '@traq-flavored-markdown/core'
import { string } from '@traq-flavored-markdown/core/validation'

const badge = defineNode({
  kind: 'app.badge',
  data: { label: string },
  structure: { role: 'inline', children: 'leaf' }
})

const badgeSchema = createDocumentSchema({ definitions: [badge] })
const appSchema = profileSchema.extend({ definitions: [badge] })
const checked = document.withSchema(appSchema)
```

The independent `badgeSchema` accepts only badges. The extended schema checks
the full tree against profile and application definitions, including child
roles and any required direct parents. The checked view shares its source,
node identities and traversal order with the original document. Each view
retains its own set of validated definitions.

When the two schemas share the same node definition, `withSchema` reuses its
payload check. New definitions and replacements validate each matching payload.
Parent and child rules are checked against the selected schema. Keep payload
validators deterministic and independent of call counts.

`DocumentValidationError` carries a field path and, for node failures, the
sequence of child indices in `nodePath`. Limit errors report `resource` and
`limit`, including a zero limit. `actual` is present when the amount was measured.

Import `Document`, `Node`, `SourceText` and schema definitions from
`@traq-flavored-markdown/core`. Codec and runtime authors can import
`createDocument` and `FlatInput` from
`@traq-flavored-markdown/core/spi`. Call `createDocument({ input, schema, limits })`
to validate decoded tree or flat input and own an immutable snapshot.
For an existing document, use `document.withSchema(schema, limits)`.

Codecs that supply syntax can create a private provider with
`createSyntaxProvider<Facts, Marker>()` from the same SPI. Call
`provider.create({ input, schema, limits }, decode)` to validate the tree
and pass the source and node count to `decode`. Return `{ nodes, detached }`
with one immutable fact or `null` per preorder node and the detached markers.
The codec validates the facts and markers. The provider owns the arrays and
checks the node count. Schema views share the same records and preserve
`provider.owns(document)` across revalidation.

`defineRenderPlugin(configure)` runs a synchronous setup once and captures its
registrations. Pass one plugin or a list of plugins to `createRenderer`.
For a single setup, `createRenderer(configure)` captures it directly.

Each handled node kind needs exactly one `handlers.add(definition, handler)`
across the composition. All registrations for that kind must use the same
definition. The last `replace` selects the implementation. Then `wrap` and
`attributes` decorate it in registration order, with later decorators on
the outside. A plugin can therefore decorate a node before its base is added.

Handlers return plain text or `Html`. Use `ctx.element` or `ctx.voidElement` for the
main element, `html.element` for supporting elements and `html.fragment` to
combine text and elements. The renderer escapes plain text and attribute
values. Reserve `html.raw` for trusted markup.
The renderer verifies each required definition against the document. Pass a
`RenderPlan` to `renderer.render(document, plan)` for one rendering. To reuse
a projection, prepare a view with a `RenderSession` from
`@traq-flavored-markdown/core/renderer`.

```ts
const session = new RenderSession(document)
const view = session.view({
  roots: document.children,
  rootSeparator: ' ',
  changes: [
    { kind: 'omit', node: hiddenNode },
    { kind: 'replaceChildren', node: link, text: 'Attachment' }
  ]
})
const markup = renderer.render(view)
```

Each node accepts one change. The view validates node ownership and snapshots
the plan before dispatch. Omissions remove a node from selected roots and
from its parent's visible children. Replacements retain the handler for the
node and supply plain text in place of its children. An empty replacement
is valid. Root separators and replacements are escaped as text.

Views in one session share URL decisions by policy and destination. Start a
fresh session to re-evaluate a changed policy. Each direct call with a
document starts its own session.

Within a handler, `ctx.document` provides the original source and navigation.
`ctx.renderChildren()` dispatches visible children and `ctx.renderNode(node)` preserves original ancestry.
Use `ctx.renderChildren('', { insideLink: true })` for link labels. Descendants
inherit the link state for that call.

The Go packages `packages/core/go/ast` and `packages/core/go/contract` own
the shared document and its binary and JSON contracts. Plugins provide the typed
payloads. The SDK owns the Wasm transport.
