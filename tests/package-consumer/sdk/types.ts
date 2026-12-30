import * as coreSpi from '@traq-flavored-markdown/core/spi'
import * as messages from '@traq-flavored-markdown/profile-traq/messages'
import * as traq from '@traq-flavored-markdown/traq'
import type { Node as UnknownNode } from '@traq-flavored-markdown/core'
import type { EditorPrefix } from '@traq-flavored-markdown/editor-core'
import {
  analyzeForEditing,
  createMarkdownServices
} from '@traq-flavored-markdown/editor-traq'
import {
  type Reference,
  names
} from '@traq-flavored-markdown/plugin-traq/nodes'
import { dom } from '@traq-flavored-markdown/profile-traq/adapters'
import type { NodeVariant } from '@traq-flavored-markdown/profile-traq/nodes'
import { bindReferenceEmbedding } from '@traq-flavored-markdown/profile-traq/spi'
import type { Document, Runtime } from '@traq-flavored-markdown/sdk'
import type { RuntimeImplementation } from '@traq-flavored-markdown/sdk/spi'
import {
  type EmbeddedKind,
  type MessageExtraction,
  type Output,
  type Parser,
  type PlainTextRendererOptions,
  type Processor,
  type ReferenceEmbeddingPlan,
  type SyntaxDocument,
  type Document as TraqDocument,
  ast,
  combine,
  createRuntime,
  extractMessage,
  plainText,
  references,
  v1
} from '@traq-flavored-markdown/traq'

import {
  createHtmlRenderer as composeHtml,
  createBrowserRuntime,
  isKnownNode,
  schema
} from '../../support/markdown-host.ts'

const projections = combine({
  document: ast,
  text: plainText({ whitespace: 'preserve' }),
  extraction: extractMessage({ origin: '' }),
  plan: references.embeddingPlan
})
// @ts-expect-error The standalone text output requires a supported whitespace policy.
plainText({ whitespace: 'unknown' })
// @ts-expect-error Whitespace policy belongs to plain text.
extractMessage({ whitespace: 'preserve' })

declare const implementation: RuntimeImplementation
const application: Runtime = implementation
const runtime = await createRuntime()
const bundled: Runtime = runtime
void [application, bundled]

// @ts-expect-error Extension sessions belong to runtime implementations.
void application.openExtension
// @ts-expect-error Bundled runtimes expose only application methods.
void runtime.openExtension
// @ts-expect-error Lifecycle checks are private to the SDK.
void implementation.checkOpen
// @ts-expect-error Request snapshots use the active transport limits internally.
void implementation.snapshotConfiguration
// @ts-expect-error The extension descriptor belongs to traq/spi.
void traq.processingExtension
const capabilities: traq.RuntimeCapabilities = runtime.capabilities
const catalog: traq.GrammarCatalog = capabilities.catalog
declare const failure: traq.MarkdownError
const phase: traq.ParsePhase | undefined = failure.phase
const selection: traq.GrammarConfiguration = v1.configuration()
void [catalog, phase, selection]
// @ts-expect-error Runtime bindings construct plans through profile-traq/spi.
void messages.bindReferenceEmbedding
const boundPlan: ReferenceEmbeddingPlan = bindReferenceEmbedding('', [])
void boundPlan
// @ts-expect-error SourceText belongs to the public core entry point.
void coreSpi.SourceText
// @ts-expect-error Runtime adapters construct snapshots through the SPI factories.
void coreSpi.Document
// @ts-expect-error Providers identify their own records without exposing other codecs.
void coreSpi.syntaxOwner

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
const extractor = extractMessage({ origin: '' })
const output: MessageExtraction = runtime.prepare(extractor).process(document)
const renderer = plainText({ whitespace: 'preserve' })
const rendered: string = runtime.prepare(renderer).process(document)

const processed = grammar.withOutput(projections).parse('text')
using processor: Processor<typeof processed> = runtime.prepare(projections)
const fromDocument: typeof processed = processor.process(document)
// @ts-expect-error A processor takes a validated document.
processor.process('text')
// @ts-expect-error A processor has no source parser.
processor.parse('text')
void fromDocument
const processedText: string = processed.text
const jobs: Record<string, Output<unknown>> = { text: renderer }
const dynamic = grammar.withOutput(combine(jobs)).parse('text')
// @ts-expect-error A dynamically selected output has an unknown result.
const wrongResult: number = dynamic.text!
void wrongResult

// @ts-expect-error Symbol keys cannot be represented by the output dictionary.
combine({ text: renderer, [Symbol()]: extractor })
// @ts-expect-error Plain functions are not outputs.
combine({ text: processor.process })
// @ts-expect-error Output maps must be synchronous.
ast.map(async doc => doc.nodeCount)
// @ts-expect-error Promise-returning callbacks are not synchronous.
ast.map(() => Promise.resolve(1))
declare const mixed: () => number | Promise<number>
// @ts-expect-error A single asynchronous branch makes the result unsafe.
ast.map(mixed)
// @ts-expect-error The runtime also rejects thenables with a custom signature.
ast.map(() => ({ then: (callback: () => void) => callback() }))
const record: Output<{ then: string }> = ast.map(() => ({ then: 'later' }))
void record
const markdown: string = processed.extraction.messageMarkdown
const snapshot: TraqDocument = processed.document
const plan: ReferenceEmbeddingPlan = processed.plan
const embedded: string = plan.apply(() => undefined)

// @ts-expect-error Output names are inferred from the requested operations.
void processed.other
// @ts-expect-error Native operations require a prepared parser or processor.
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

const mentions: readonly string[] = output.references.mentions
// @ts-expect-error shared results preserve nested collection ownership
output.references.mentions.push('changed')
const browserRuntime = await createBrowserRuntime()
using browserGrammar = browserRuntime.compile(v1)
using browserParser = browserGrammar.withOutput(ast)
const browserDocument: TraqDocument = browserParser.parse('text')
using browserSyntaxParser = browserGrammar.withOutput(ast.withSyntax())
const browserSyntax: SyntaxDocument = browserSyntaxParser.parse('text')
using browserProcessor = browserRuntime.prepare(ast.withSyntax())
const preserved: SyntaxDocument = browserProcessor.process(browserSyntax)
void preserved
for (const marker of browserSyntax.detachedMarkers) {
  if (marker.kind === 'prefix') {
    const columns: number = marker.columns
    const text: string = marker.text
    void [columns, text]
  }
}
const browserOptions: PlainTextRendererOptions = { whitespace: 'preserve' }
const embeddedKind: EmbeddedKind | undefined =
  output.references.embeddings[0]?.type
browserDocument.withSchema(schema)
browserRuntime.prepare(plainText(browserOptions))
void [browserSyntax, embeddedKind]

browserRuntime.prepare(extractMessage({ origin: '' }))
void [mentions, rendered, customHtml, processedText, markdown, embedded]
browserRuntime.dispose()
// @ts-expect-error Extractor has no host AST parsing API
extractor.parse('x')
// @ts-expect-error MessageExtractorOptions are generated from Rust.
extractMessage({ origin: 4 })
runtime.dispose()
