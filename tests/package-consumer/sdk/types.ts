import type { Node as UnknownNode } from '@traq-flavored-markdown/core'
import {
  type Reference,
  names
} from '@traq-flavored-markdown/plugin-traq/nodes'
import { analyzeForEditing } from '@traq-flavored-markdown/profile-traq/editor'
import type { NodeVariant } from '@traq-flavored-markdown/profile-traq/nodes'
import type {
  Document,
  Outputs,
  SyntaxTable
} from '@traq-flavored-markdown/sdk'
import type { EditorPrefix } from '@traq-flavored-markdown/sdk/editor'
import {
  type EmbeddedKind,
  type MessageExtraction,
  type PlainTextRendererOptions,
  type ReferenceEmbeddingPlan,
  type Document as TraqDocument,
  createRuntime,
  planReferenceEmbedding,
  v1
} from '@traq-flavored-markdown/traq'

import {
  createHtmlRenderer as composeHtml,
  createBrowserRuntime,
  isKnownNode,
  schema
} from '../../support/markdown-host.ts'

const runtime = await createRuntime()
const parser = runtime.createParser(v1)
const document: Document<NodeVariant> = parser.parse('text')
const captured = parser.parseWithSyntax('**text**')
const editing = analyzeForEditing(captured)
const prefix: EditorPrefix | undefined = editing.lines[0]?.containers[0]?.prefix
void prefix

const selected = editing.nodes[0]
if (!selected) throw new Error('Expected an editor node')

const sourceFacts = captured.syntaxFor(selected.node)
// @ts-expect-error source facts belong to the immutable parsed snapshot.
sourceFacts.children.push(sourceFacts)
const offset: number = captured.document.source.utf16Offset(0)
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
runtime.createParser(storedGrammarVersion)
const extractor = runtime.createMessageExtractor({ origin: '' })
const output: MessageExtraction = extractor.extract(document)
const renderer = runtime.createPlainTextRenderer({ whitespace: 'preserve' })
const plainText: string = renderer.render(document)

const processed = parser.process('text', {
  document: doc => doc,
  text: renderer.render,
  extraction: extractor.extract,
  plan: planReferenceEmbedding
})
const processedText: string = processed.text
const jobs: Outputs<NodeVariant> = { text: () => 'hi' }
const dynamic = parser.process('text', jobs)
// @ts-expect-error A dynamically selected output has an unknown result.
const wrongResult: number = dynamic.text!
void wrongResult

// @ts-expect-error Symbol keys cannot be represented by the output dictionary.
parser.process('text', { text: renderer.render, [Symbol()]: extractor.extract })
const markdown: string = processed.extraction.messageMarkdown
const snapshot: TraqDocument = processed.document
const plan: ReferenceEmbeddingPlan = processed.plan
const embedded: string = plan.apply(() => undefined)

// @ts-expect-error Output names are inferred from the requested operations.
void processed.other
// @ts-expect-error Native operations run through the parser.
planReferenceEmbedding(snapshot)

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
const browserParser = browserRuntime.createParser(v1)
const browserDocument: TraqDocument = browserParser.parse('text')
const browserSyntax: SyntaxTable = browserParser.parseWithSyntax('text').syntax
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
