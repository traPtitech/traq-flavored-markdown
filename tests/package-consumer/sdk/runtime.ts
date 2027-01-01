import { deepStrictEqual } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { argv } from 'node:process'

import { analyzeForEditing } from '@traq-flavored-markdown/editor-traq'
import {
  ast,
  combine,
  createRuntime,
  extractMessage,
  grammarOf,
  plainText,
  references,
  v1
} from '@traq-flavored-markdown/traq'
import { names } from '@traq-flavored-markdown/traq/nodes'
import { createHtmlRenderer } from '@traq-flavored-markdown/traq/renderer'
import { processingExtension } from '@traq-flavored-markdown/traq/spi'
import {
  commonmark,
  extensions,
  traq
} from '@traq-flavored-markdown/traq/syntax'

const check = (condition: unknown, message: string) => {
  if (!condition) throw new Error(message)
}

const readBytes = async (url: URL) => new Uint8Array(await readFile(url))

for (const dependency of ['highlight.js', 'katex']) {
  let installed = false

  try {
    import.meta.resolve(dependency)
    installed = true
  } catch {}

  check(
    !installed,
    dependency + ' should be optional for runtime and custom renderers'
  )
}

const bytes = await readBytes(
  new URL(import.meta.resolve('@traq-flavored-markdown/traq/parser.wasm'))
)

const output = combine({
  extraction: extractMessage(),
  text: plainText(),
  plan: references.embeddingPlan,
  restored: references.unembeddedSource
})
const runtime = await createRuntime()

check(
  runtime.capabilities.extensions.includes(processingExtension.name),
  'The packed runtime must support the published processing extension'
)

using grammar = runtime.compile(v1)
using parser = grammar.withOutput(ast)
using syntaxParser = grammar.withOutput(ast.withSyntax())
const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))

const hash = [...digest]
  .map(byte => byte.toString(16).padStart(2, '0'))
  .join('')

const contract = JSON.parse(
  await readFile(
    new URL(import.meta.resolve('@traq-flavored-markdown/traq/contract.json')),
    'utf8'
  )
) as { sha256: string }

check(
  hash === contract.sha256,
  'Packed Wasm hash does not match the installed contract'
)

const expectedHash = argv[2]
check(hash === expectedHash, 'Packed Wasm hash does not match the contract')

try {
  const custom = grammarOf(
    traq.spoiler({ delimiter: '!!' }),
    commonmark.core,
    traq.spoiler()
  )
  const sample = '!!hidden!! $x$'
  const restoredGrammar = v1.without(extensions.math).with(extensions.math)

  deepStrictEqual(
    runtime.compile(restoredGrammar).withOutput(ast).parseInline(sample)
      .children,
    parser.parseInline(sample).children
  )
  check(
    runtime.compile(custom).withOutput(ast).parseInline(sample).children[0]
      ?.kind === 'traq.spoiler',
    'The packed runtime must resolve named spoiler variants'
  )

  const captured = syntaxParser.parse('😀 **hello**')
  const editing = analyzeForEditing(captured)

  const strong = editing.nodes.find(
    entry => entry.node.kind === 'commonmark.strong'
  )!

  deepStrictEqual(
    strong.content,
    [{ from: 5, to: 10 }],
    'Packed editor ranges must use original UTF-16 coordinates'
  )

  check(
    captured.syntaxFor(strong.node)?.markers.length === 2,
    'Packed source facts did not bind to the document'
  )

  check(
    parser.parseInline(':stamp:').children[0]?.kind === names.Stamp,
    'Packed parser did not parse injected traQ syntax'
  )

  check(
    createHtmlRenderer({
      math: { render: (tex, _display, ctx) => ctx.element('math', {}, tex) }
    }).render(parser.parseInline('$x$')) === '<math>x</math>',
    'Custom adapters should work without bundled dependencies'
  )

  using processor = runtime.prepare(output)
  const hello = processor.process(parser.parse('**hello**'))

  check(hello.text === 'hello', 'Packed native text renderer failed')

  deepStrictEqual(
    hello.extraction,
    {
      messageMarkdown: '**hello**',
      attachments: [],
      citations: [],
      references: {
        mentions: [],
        groupMentions: [],
        channelLinks: [],
        embeddings: []
      }
    },
    'Packed extractor returned an unexpected result'
  )

  const input =
    '@alice !{"type":"channel","id":"00000000-0000-0000-0000-000000000001","raw":"#general"}'
  using projections = grammar.withOutput(output)
  const { plan, restored, text, extraction } = projections.parse(input)
  const processed = processor.process(parser.parse(input))
  deepStrictEqual(processed.text, text)
  deepStrictEqual(processed.extraction, extraction)
  deepStrictEqual(processed.plan.candidates, plan.candidates)
  deepStrictEqual(processed.restored, restored)

  check(
    plan.candidates[0]?.name === 'alice',
    'Packed embedding plan missed an unresolved reference'
  )
  check(
    restored === '@alice #general',
    'Packed restoration did not preserve the reference label'
  )
} finally {
  runtime.dispose()
}

console.log('Packed TypeScript consumer passed')
