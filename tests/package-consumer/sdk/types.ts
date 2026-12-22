import type { Node as UnknownNode } from '@traq-flavored-markdown/core'
import type { EditorPrefix } from '@traq-flavored-markdown/editor-core'
import {
  type Reference,
  names
} from '@traq-flavored-markdown/plugin-traq/nodes'
import { dom } from '@traq-flavored-markdown/profile-traq/adapters'
import {
  analyzeForEditing,
  createMarkdownServices
} from '@traq-flavored-markdown/profile-traq/editor'
import type { NodeVariant } from '@traq-flavored-markdown/profile-traq/nodes'
import type { Document } from '@traq-flavored-markdown/sdk'
import {
  type EmbeddedKind,
  type MessageExtraction,
  type Output,
  type Parser,
  type PlainTextRendererOptions,
  type ReferenceEmbeddingPlan,
  type SyntaxDocument,
  type Document as TraqDocument,
  ast,
  combine,
  createRuntime,
  references,
  v1
} from '@traq-flavored-markdown/traq'

import {
  createHtmlRenderer as composeHtml,
  createBrowserRuntime,
  isKnownNode,
  schema
} from '../../support/markdown-host.ts'

const runtime = await createRuntime()
using grammar = runtime.compile(v1)
using parser = grammar.withOutput(ast)
using syntaxParser = grammar.withOutput(ast.withSyntax())
const document: Document<NodeVariant> = parser.parse('text')
const captured: SyntaxDocument = syntaxParser.parse('**text**')
const typedParser: Parser<TraqDocument> = parser
void typedParser
const editing = analyzeForEditing(captured)
const prefix: EditorPrefix | undefined = editing.lines[0]?.containers[0]?.prefix
void prefix

const selected = editing.nodes[0]
if (!selected) throw new Error('Expected an editor node')

const services = createMarkdownServices({
  parser: syntaxParser,
  renderer: composeHtml({ serialize: dom() })
})
declare const host: HTMLElement
services.render(captured, selected.node).mount(host).dispose()

// @ts-expect-error Inline previews require a renderer with a mount lifecycle.
createMarkdownServices({ parser: syntaxParser, renderer: composeHtml() })

const sourceFacts = captured.syntaxFor(selected.node)
// @ts-expect-error source facts belong to the immutable parsed snapshot.
sourceFacts?.markers.push(sourceFacts)
const offset: number = captured.source.utf16Offset(0)
void offset

for (const node of document.children) {
  if (node.kind === names.Reference) {
    const reference: Reference = node.data
    const id: string = reference.id
    void id
  }
}

declare const unknownNode: UnknownNode

if (isKnownNode(unknownNode) && unknownNode.kind === names.Reference) {
  const id: string = unknownNode.data.id
  void id
}

declare const storedGrammarVersion: string

// @ts-expect-error A Grammar instance is required.
runtime.compile(storedGrammarVersion)
const extractor = runtime.createMessageExtractor({ origin: '' })
const output: MessageExtraction = extractor.extract(document)
const renderer = runtime.createPlainTextRenderer({ whitespace: 'preserve' })
const plainText: string = renderer.render(document)

const processed = grammar
  .withOutput(
    combine({
      document: ast,
      text: renderer,
      extraction: extractor,
      plan: references.embeddingPlan
    })
  )
  .parse('text')
const processedText: string = processed.text
const jobs: Record<string, Output<unknown>> = { text: renderer }
const dynamic = grammar.withOutput(combine(jobs)).parse('text')
// @ts-expect-error A dynamically selected output has an unknown result.
const wrongResult: number = dynamic.text!
void wrongResult

// @ts-expect-error Symbol keys cannot be represented by the output dictionary.
combine({ text: renderer, [Symbol()]: extractor })
// @ts-expect-error Plain functions are not outputs.
combine({ text: renderer.render })
// @ts-expect-error Output maps must be synchronous.
ast.map(async doc => doc.nodeCount)
// @ts-expect-error Promise-returning callbacks are not synchronous.
ast.map(() => Promise.resolve(1))
const markdown: string = processed.extraction.messageMarkdown
const snapshot: TraqDocument = processed.document
const plan: ReferenceEmbeddingPlan = processed.plan
const embedded: string = plan.apply(() => undefined)

// @ts-expect-error Output names are inferred from the requested operations.
void processed.other
// @ts-expect-error Native operations run through the parser.
references.embeddingPlan(snapshot)

const customHtml: string = composeHtml({ math: { render: tex => tex } }).render(
  snapshot
)

const snapshotNode = snapshot.children[0]

if (
  snapshotNode &&
  isKnownNode(snapshotNode) &&
  snapshotNode.kind === names.Stamp
) {
  // @ts-expect-error generated guards preserve snapshot payload ownership
  snapshotNode.data.effects.animations.push('rotate')
}

runtime.createMessageExtractor({})
const mentions: string[] = output.references.mentions
const browserRuntime = await createBrowserRuntime()
using browserGrammar = browserRuntime.compile(v1)
using browserParser = browserGrammar.withOutput(ast)
const browserDocument: TraqDocument = browserParser.parse('text')
using browserSyntaxParser = browserGrammar.withOutput(ast.withSyntax())
const browserSyntax: SyntaxDocument = browserSyntaxParser.parse('text')
void browserSyntax.detachedMarkers
const browserOptions: PlainTextRendererOptions = { whitespace: 'preserve' }
const embeddedKind: EmbeddedKind | undefined =
  output.references.embeddings[0]?.type
schema.createDocument(browserDocument)
browserRuntime.createPlainTextRenderer(browserOptions)
void [browserSyntax, embeddedKind]

browserRuntime.createMessageExtractor({ origin: '' })
browserRuntime.createPlainTextRenderer({})
void [mentions, plainText, customHtml, processedText, markdown, embedded]
browserRuntime.dispose()
// @ts-expect-error Extractor has no host AST parsing API
extractor.parse('x')
// @ts-expect-error MessageExtractorOptions are generated from Rust.
runtime.createMessageExtractor({ origin: 4 })
runtime.dispose()
