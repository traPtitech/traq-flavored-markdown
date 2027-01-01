import { readFile } from 'node:fs/promises'

import { createRenderer } from '@traq-flavored-markdown/core/renderer'
import '@traq-flavored-markdown/plugin-commonmark/highlight'
import { createHtmlPlugin } from '@traq-flavored-markdown/plugin-commonmark/renderer'
import '@traq-flavored-markdown/plugin-extensions/math'
import { v1 } from '@traq-flavored-markdown/profile-traq'
import { createAst } from '@traq-flavored-markdown/sdk/spi'

import * as rendering from '../../support/traq-markdown.ts'
import { adapters, createRuntime, schema } from '../../support/traq-markdown.ts'

const check = (condition: unknown, message: string) => {
  if (!condition) throw new Error(message)
}

let missingPackageError: unknown

try {
  import.meta.resolve('markdown-it')
} catch (error) {
  missingPackageError = error
}

check(
  (missingPackageError as { code?: unknown })?.code === 'ERR_MODULE_NOT_FOUND',
  'markdown-it unexpectedly escaped into the packed package'
)

const css = await readFile(
  new URL(
    import.meta.resolve('@traq-flavored-markdown/profile-traq/index.css')
  ),
  'utf8'
)

check(
  ['.markdown-body', '.spoiler', '.katex-block', '.emoji-effect'].every(
    selector => css.includes(selector)
  ),
  'Packed CSS is missing expected selectors'
)

const runtime = await createRuntime(
  await readFile(
    new URL(import.meta.resolve('@traq-flavored-markdown/traq/parser.wasm'))
  )
)

try {
  using grammar = runtime.compile(v1)
  using parser = grammar.withOutput(createAst(schema))
  const document = parser.parse('**package** $x$ !!hidden!! :0xff0000:')

  const output = rendering.createHtmlRenderer(adapters.html).render(document)

  for (const text of [
    '<strong>package</strong>',
    'katex',
    'spoiler',
    'fill="#ff0000"'
  ]) {
    check(output.includes(text), text)
  }

  const messages = rendering.createMessageView({
    renderers: rendering.createMessageRenderers(),
    origin: 'https://q.example.test'
  })

  const message = messages.prepare(
    parser.parse(
      'hello\nhttps://q.example.test/files/00000000-0000-0000-0000-000000000001'
    )
  )
  const html = message.renderCondensed()
  const cards = message.resourceLinks

  check(html === 'hello', 'Packed condensed renderer changed the message text')

  check(
    cards[0]?.type === 'file' && message.endsWithStandaloneLink,
    'Packed card extractor did not find the file card'
  )

  const custom = createRenderer(createHtmlPlugin())

  check(
    custom.render(parser.parseInline('**shared declaration**')) ===
      '<strong>shared declaration</strong>',
    'Packed shared renderer did not preserve CommonMark strong text'
  )
} finally {
  runtime.dispose()
}

console.log(
  'Packed renderer consumer: declarations, HTML, CSS, and Wasm integration passed'
)
