import {
  type RenderedContent,
  dom
} from '@traq-flavored-markdown/traq/adapters'
import { ast, createRuntime, v1 } from '@traq-flavored-markdown/traq/browser'
import '@traq-flavored-markdown/traq/index.css'
import 'highlight.js/styles/default.css'
import 'katex/dist/katex.min.css'

import {
  createHtmlRenderer,
  createMessageRenderers,
  createMessageView,
  withDefaultAdapters
} from '../../support/traq-markdown.ts'

const runtime = await createRuntime()
const parser = runtime.compile(v1).withOutput(ast)

const renderer = createHtmlRenderer(
  withDefaultAdapters({
    serialize: dom(),
    images: { validate: value => value.startsWith('/tests/browser/') }
  })
)

const gallery = document.querySelector('#gallery')!

const append = (
  id: string,
  content: RenderedContent | string,
  className = 'markdown-body'
) => {
  const section = document.createElement('section')
  section.id = id
  section.className = className
  gallery.append(section)
  if (typeof content === 'string') section.textContent = content
  else {
    content.mount(section)
  }
  return section
}

const samples = {
  blocks:
    '# Heading\n\n- first\n- second\n\n> quoted\n\n##### Small heading\n\n###### Smallest heading',
  table: '| left | right |\n| :--- | ---: |\n| a | b |\n| c | d |',
  inline: '**bold** *italic* ~~gone~~ ==marked== !!**secret**!! :0xff0000:',
  effects: ':0xf00.large.conga.conga:',
  colors: ':0xf00: :0xf008: :0xff0000: :0xff000080: :0xf000: :0xff0000ff:',
  math: '$x^2$\n\n```js\nconst answer = 42\n```',
  safe: '<img src=x onerror="document.body.dataset.injected=1"> [unsafe](javascript:alert(1)) [safe](https://example.test)',
  image: '![alternative](/tests/browser/fixtures/pixel.svg)',
  fallback:
    '![**important** `code` !{"type":"channel","raw":"#general","id":"00000000-0000-0000-0000-000000000001"}](https://example.test/no.png)',
  links:
    'hogehoge(https://example.test/a)fugafuga\nhttps://example.test/tail_\nhttps://example.test/tail-\nhttps://example.test/~user/page\n~~https://example.test/a~~\n<https://example.test/a(b)~_->\n_<https://example.test/a_>_\nhogehoge(https://en.wikipedia.org/wiki/Function_(mathematics))fugafuga\nhttps://example.test/a(b(c))\nhttps://example.test/a(b'
}

for (const [id, source] of Object.entries(samples)) {
  append(id, renderer.render(parser.parse(source)))
}

const messages = createMessageView({
  origin: 'https://q.example.test',
  renderers: createMessageRenderers(withDefaultAdapters({ serialize: dom() }))
})

const message = parser.parse(
  'hello\nhttps://q.example.test/files/00000000-0000-0000-0000-000000000001'
)

const prepared = messages.prepare(message)
append('standard', prepared.renderStandard())
append('condensed', prepared.renderCondensed(), 'markdown-inline-body')

append('cards', prepared.resourceLinks.map(card => card.type).join(', '), '')

const original = parser.parseInline('original')
const originalView = append('original', renderer.render(original))
const editedView = append('edited', '')

document.querySelector('#edit')!.addEventListener('click', () => {
  const edited = parser.parseInline('modified')
  renderer.render(edited).mount(editedView)
  renderer.render(original).mount(originalView)
})

document.querySelector('#status')!.textContent = 'Ready'
