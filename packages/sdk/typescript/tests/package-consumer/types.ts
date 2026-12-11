import { DocumentContext } from '@traq-flavored-markdown/core'
import type { ReadonlyNode as UnknownNode } from '@traq-flavored-markdown/core'
import {
  type Reference,
  names
} from '@traq-flavored-markdown/plugin-traq/nodes'
import { type Extraction } from '@traq-flavored-markdown/sdk'
import {
  type ParsedDocument,
  type ReadonlyDocument,
  createRuntime,
  isGrammarPresetId,
  isKnownNode,
  presets
} from '@traq-flavored-markdown/sdk'
import {
  type ParsedDocument as BrowserDocument,
  type ProcessorOptions as BrowserProcessorOptions,
  type EmbeddedKind,
  type SyntaxTree,
  schema as browserSchema,
  isGrammarPresetId as isBrowserPreset,
  loadRuntime
} from '@traq-flavored-markdown/sdk/browser'
import {
  type EditorPrefix,
  analyzeForEditing
} from '@traq-flavored-markdown/sdk/editor'
import { createHtmlRenderer as composeHtml } from '@traq-flavored-markdown/sdk/renderer'

const runtime = await createRuntime(new Uint8Array())
const parser = runtime.createParser(presets.traq.v1)
const document: ParsedDocument = parser.parse('text')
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

for (const node of document.document.children) {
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

if (isGrammarPresetId(storedGrammarVersion)) {
  runtime.createParser(storedGrammarVersion)
}

// @ts-expect-error Stored strings must be checked against the generated catalog.
runtime.createParser(storedGrammarVersion)
const extractor = runtime.createExtractor({ origin: '' })
const output: Extraction = extractor.extract(document)
const plainText: string = runtime.createPlainTextRenderer().render(document)

const processed = runtime
  .createProcessor(presets.traq.v1, { whitespace: 'preserve' })
  .process('text')

const processedDocument: ReadonlyDocument = processed.context.document
const snapshot = new DocumentContext(processedDocument)
runtime.createPlainTextRenderer().render(snapshot.document)

const customHtml: string = composeHtml({ math: { render: tex => tex } }).render(
  snapshot.document
)

const snapshotNode = snapshot.document.children[0]

if (
  snapshotNode &&
  isKnownNode(snapshotNode) &&
  snapshotNode.kind === names.Stamp
) {
  // @ts-expect-error generated guards preserve snapshot payload ownership
  snapshotNode.data.effects.animations.push('rotate')
}

runtime.createExtractor({})
const mentions: string[] = output.references.mentions
const browserRuntime = await loadRuntime()
const browserParser = browserRuntime.createParser(presets.traq.v1)
const browserDocument: BrowserDocument = browserParser.parse('text')
const browserSyntax: SyntaxTree = browserParser.parseWithSyntax('text').syntax
const browserOptions: BrowserProcessorOptions = { whitespace: 'preserve' }
const embeddedKind: EmbeddedKind | undefined =
  output.references.embeddings[0]?.type
browserSchema.createDocument(browserDocument)
browserRuntime.createProcessor(presets.traq.v1, browserOptions)
void [browserSyntax, embeddedKind]

if (isBrowserPreset(storedGrammarVersion)) {
  browserRuntime.createParser(storedGrammarVersion)
}

browserRuntime.createExtractor({ origin: '' })
browserRuntime.createPlainTextRenderer({})
void [mentions, plainText, customHtml]
// @ts-expect-error The SDK owns the shared browser Runtime's lifetime.
browserRuntime.dispose()
// @ts-expect-error Extractor has no host AST parsing API
extractor.parse('x')
// @ts-expect-error ExtractorOptions are generated from Rust
runtime.createExtractor({ origin: 4 })
runtime.dispose()
