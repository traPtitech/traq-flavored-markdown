import { createDocument } from '@traq-flavored-markdown/core/spi'
import { parseResourceLink } from '@traq-flavored-markdown/profile-traq/messages'
import { ast, combine } from '@traq-flavored-markdown/traq'
import { expect, test } from 'bun:test'

import {
  createHtmlRenderer,
  createMessageRenderers,
  createMessageView,
  defineRenderPlugin,
  definitions,
  schema,
  withDefaultAdapters
} from '../../../../support/traq-markdown.ts'
import { commonParser, grammar, parser } from './setup.js'

const origin = 'https://q.example.test',
  fileId = '00000000-0000-0000-0000-000000000001',
  messageId = '00000000-0000-0000-0000-000000000002'

const file = origin + '/files/' + fileId,
  quote = origin + '/messages/' + messageId

const renderers = createMessageRenderers(withDefaultAdapters())
const view = createMessageView({ origin, renderers })

test('message renderers capture labels and adapt block math to the selected view', () => {
  const math = {
    render: (tex: string, display: boolean) =>
      (display ? 'block-' : 'inline-') + tex
  }
  const labels = { file: 'my-file', message: 'my-quote' }
  const pair = createMessageRenderers({ labels, math })
  const custom = createMessageRenderers({
    math: { ...math, renderCondensed: tex => 'compact-' + tex }
  })

  labels.file = 'changed'
  labels.message = 'changed'
  math.render = () => 'changed'

  const equation = parser.parse('$$x$$')
  expect(pair.standard.render(equation)).toContain('block-x')
  expect(pair.condensed.render(equation)).toContain('inline-x')
  expect(custom.condensed.render(equation)).toContain('compact-x')

  const message = createMessageView({ origin, renderers: pair }).prepare(
    parser.parse(file + '\n' + quote)
  )
  const markup = message.renderCondensed({ omitTrailingLinks: [] })
  expect(markup).toContain('>my-file</a>')
  expect(markup).toContain('>my-quote</a>')
})

test('image alt projects the same child replacements and omissions as a link label', () => {
  const document = parser.parseInline('![a **b** c](https://trap.jp/)')
  const image = document.children[0]!
  const [first, strong] = image.children
  const plan = {
    changes: [
      { kind: 'replaceChildren', node: strong!, text: '<&>' },
      { kind: 'omit', node: first! }
    ] as const
  }

  const allowed = createHtmlRenderer({ images: { validate: () => true } })
  const blocked = createHtmlRenderer({ images: { validate: () => false } })

  expect(allowed.render(document, plan)).toContain('alt="&lt;&amp;&gt; c"')
  expect(blocked.render(document, plan)).toContain(
    '<strong>&lt;&amp;&gt;</strong> c'
  )
  expect(
    allowed.render(document, {
      changes: [{ kind: 'replaceChildren', node: image, text: 'a&b' }]
    })
  ).toContain('alt="a&amp;b"')
  expect(allowed.render(document)).toContain('alt="a b c"')
})

test('message renderers keep telephone links and preserve rejected link labels', () => {
  for (const renderer of ['renderStandard', 'renderCondensed'] as const) {
    expect(
      view
        .prepare(parser.parse('[090-1234-5678](tel:+819012345678)'))
        [renderer]()
    ).toContain('href="tel:+819012345678"')

    expect(view.prepare(parser.parse('<hoge:hoge>'))[renderer]()).toContain(
      'hoge:hoge'
    )

    expect(view.prepare(parser.parse('a <em>b</em>'))[renderer]()).toContain(
      'a &lt;em&gt;b&lt;/em&gt;'
    )
  }
})

test('resource links normalize identifiers and require exact paths', () => {
  const uppercase = origin + '/files/ABCDEF00-0000-0000-0000-000000000001'

  expect(parseResourceLink(uppercase, origin)).toEqual({
    type: 'file',
    id: 'abcdef00-0000-0000-0000-000000000001'
  })

  expect(parseResourceLink(file + '/extra', origin)).toBeUndefined()
  expect(parseResourceLink(file + '/', origin)).toBeUndefined()

  expect(
    view.prepare(parser.parse(file + '/extra')).renderStandard()
  ).toContain(file + '/extra')
})

test('message views share the original tree and use the current link policy', () => {
  const document = parser.parse('本文\n' + file + '\n' + quote)
  const snapshot = structuredClone(document.children)

  expect(Object.keys(view).sort()).toEqual([
    'condensed',
    'endsWithStandaloneLink',
    'prepare',
    'resourceLinks',
    'standard'
  ])

  const prepared = view.prepare(document)

  expect(prepared.renderStandard()).toBe('<p>本文</p>\n')
  expect(prepared.renderCondensed()).toBe('本文')
  expect(prepared.endsWithStandaloneLink).toBe(true)
  expect(prepared.resourceLinks).toEqual([
    { type: 'file', id: fileId },
    { type: 'message', id: messageId }
  ])
  expect(document.children).toEqual(snapshot)

  let allow = true
  const renderer = createMessageView({
    origin,
    renderers: createMessageRenderers({ links: { validate: () => allow } })
  })
  const configured = renderer.prepare(document)

  expect(configured.resourceLinks).toEqual(prepared.resourceLinks)
  expect(configured.renderStandard()).toBe('<p>本文</p>\n')

  allow = false
  const rejected = renderer.prepare(document)
  expect(rejected.resourceLinks).toEqual([])
  expect(rejected.endsWithStandaloneLink).toBe(false)
  expect(rejected.renderStandard()).toContain(file)
  expect(rejected.renderCondensed()).toContain(quote)
  expect(prepared.renderStandard()).toBe('<p>本文</p>\n')

  expect(
    view.prepare(parser.parse(file + '\n\n' + quote)).renderStandard()
  ).toContain(file)
})

test('scheme-relative URLs share HTTPS card and resource-label behavior', () => {
  const relativeFile = file.replace('https:', '')
  const document = parser.parse('本文\n' + relativeFile)

  const prepared = view.prepare(document)

  expect(prepared.renderStandard()).toBe('<p>本文</p>\n')
  expect(prepared.renderCondensed()).toBe('本文')
  expect(prepared.resourceLinks).toEqual([{ type: 'file', id: fileId }])

  for (const render of ['renderStandard', 'renderCondensed'] as const) {
    expect(
      view.prepare(parser.parse('本文 ' + relativeFile + ' 続き'))[render]()
    ).toContain('href="' + file + '"')
  }

  expect(
    view.prepare(parser.parse('[資料](' + relativeFile + ')')).renderStandard()
  ).toContain('href="' + relativeFile + '"')
})

test('resource extraction preserves how each external URL was written', () => {
  const url = 'https://trap.jp'
  const cases = [
    ['trap.jp', 'linkify', 'bareDomain', url],
    ['//trap.jp', 'linkify', 'schemeRelative', url],
    ['<trap.jp>', 'autolink', 'bareDomain', url],
    ['<//trap.jp>', 'autolink', 'schemeRelative', url],
    ['HTTPS://trap.jp', 'linkify', 'absolute', 'HTTPS://trap.jp'],
    ['[traP](https://trap.jp)', 'explicit', 'absolute', url]
  ] as const

  const source = cases.map(([notation]) => notation).join(' ')
  const resourceLinks = view.prepare(parser.parse(source)).resourceLinks

  expect(resourceLinks).toEqual(
    cases.map(([, form, kind, url]) => ({
      type: 'url',
      form,
      destination: { kind, url }
    }))
  )

  for (const source of ['trap.jp', '//trap.jp']) {
    const document = parser.parse(source)

    const prepared = view.prepare(document)

    expect(prepared.renderStandard(), source).toContain(`href="${url}"`)
    expect(prepared.endsWithStandaloneLink, source).toBe(
      source.startsWith('//')
    )
  }
})

test('bare traQ resource URLs remain inline links', () => {
  const resourceOrigin = 'https://q.trap.jp'
  const url = resourceOrigin + '/files/' + fileId
  const document = parser.parse(url.slice('https://'.length))
  const renderer = createMessageView({ origin: resourceOrigin, renderers })

  const configured = renderer.prepare(document)

  expect(configured.renderStandard()).toContain(`href="${url}"`)
  expect(configured.resourceLinks).toEqual([])
  expect(configured.endsWithStandaloneLink).toBe(false)
})

test('resource extraction retains each visible link in source order', () => {
  const source =
    file +
    ' mid ' +
    file +
    '\n[quoted](' +
    quote +
    ')\n!!' +
    quote +
    '!!\n`' +
    quote +
    '`\nhttps://example.com\nhttps://example.com'

  expect(view.prepare(parser.parse(source)).resourceLinks).toEqual([
    { type: 'file', id: fileId },
    { type: 'file', id: fileId },
    { type: 'message', id: messageId },
    {
      type: 'url',
      form: 'linkify',
      destination: { kind: 'absolute', url: 'https://example.com' }
    },
    {
      type: 'url',
      form: 'linkify',
      destination: { kind: 'absolute', url: 'https://example.com' }
    }
  ])

  for (const source of [
    '!!' + file + '!!',
    '`' + file + '`',
    '```\n' + file + '\n```'
  ]) {
    expect(view.prepare(parser.parse(source)).resourceLinks).toEqual([])
  }

  expect(parseResourceLink(origin + '/channels/test', origin)).toBeUndefined()

  expect(
    parseResourceLink(origin + '/channels/test', origin + '/')
  ).toBeUndefined()

  expect(parseResourceLink(origin + '/files/invalid', origin)).toBeUndefined()
  expect(parseResourceLink('javascript:alert(1)', origin)).toBeUndefined()
  expect(parseResourceLink('/files/' + fileId, origin)).toBeUndefined()

  expect(parseResourceLink(file + '?download=1', origin)).toEqual({
    type: 'file',
    id: fileId
  })

  expect(
    parseResourceLink('https://other.test/files/' + fileId, origin)
  ).toEqual({ type: 'url', url: 'https://other.test/files/' + fileId })

  for (const value of [
    'https://Q.EXAMPLE.TEST/files/' + fileId,
    'https://q.example.test:443/files/' + fileId
  ]) {
    expect(parseResourceLink(value, origin)).toEqual({
      type: 'url',
      url: value
    })
  }

  expect(
    createMessageView({
      origin: origin + '///',
      renderers: createMessageRenderers()
    }).prepare(parser.parse(file)).resourceLinks
  ).toEqual([{ type: 'file', id: fileId }])
})

test('condensed labels retained card links without removing explicit labels from message content', () => {
  const document = parser.parse('[資料](' + file + ') ' + quote + ' 続き')
  const prepared = view.prepare(document)

  expect(prepared.renderStandard()).toMatch(/>資料<\/a>/)
  const text = prepared.renderCondensed()
  expect(text).toMatch(/>\[\[添付ファイル\]\]<\/a>/)
  expect(text).toMatch(/>\[\[引用メッセージ\]\]<\/a> 続き/)
  expect(view.prepare(parser.parse(file)).renderCondensed()).toBe('')

  expect(view.prepare(parser.parse('<' + file + '>')).renderStandard()).toMatch(
    /<a /
  )
})

test('condensed preserves explicit quote links and their labels', () => {
  for (const source of [
    '[AAA](' + quote + ')',
    '[**AAA**](' + quote + ')',
    '[AAA][quote]\n\n[quote]: ' + quote,
    '<' + quote + '>'
  ]) {
    const document = parser.parse(source)
    const prepared = view.prepare(document)

    const html = prepared.renderCondensed()

    expect(html).toMatch(/<a /)
    expect(html).not.toMatch(/\[\[引用メッセージ\]\]/)

    expect(html).toBe(prepared.renderStandard().trim().slice(3, -4))

    expect(prepared.resourceLinks).toEqual([{ type: 'message', id: messageId }])
  }
})

test('traQ condensed flattens full-document block structure and break nodes', () => {
  expect(
    view
      .prepare(
        createDocument({
          schema: schema.withUnknownNodes(),
          input: {
            source: '<unknown>',
            children: [{ kind: 'custom', span: { start: 0, end: 9 }, data: {} }]
          }
        })
      )
      .renderCondensed()
  ).toBe('&lt;unknown&gt;')

  for (const [source, expected] of [
    ['a\nb', 'a b'],
    ['a  \nb', 'a b'],
    ['a\n\nb', 'a b'],
    ['# heading\n\ntext', '# heading text'],
    ['- one\n- two', '- one - two'],
    ['> quote\n> next', '&gt; quote next'],
    ['| a | b |\n| - | - |\n| c | d |', '| a | b | | c | d |'],
    ['```\na\nb\n```', '<code>a\nb\n</code>']
  ] as const) {
    expect(view.prepare(parser.parse(source)).renderCondensed()).toBe(expected)
  }

  expect(view.prepare(parser.parse('a\nb')).renderStandard()).toMatch(/<br>/)

  expect(
    view.prepare(parser.parse('a\n\n\n\nb')).renderCondensed()
  ).not.toMatch(/<br>/)
})

test('condensed numbers ordered list items from the list start', () => {
  for (const [source, expected] of [
    ['1. one\n1. two\n1. three', '1. one 2. two 3. three'],
    ['4) four\n4) five', '4) four 5) five'],
    [
      '1. outer\n   1. inner\n   1. next\n1. last',
      '1. outer 1. inner 2. next 2. last'
    ]
  ] as const) {
    expect(view.prepare(parser.parse(source)).renderCondensed()).toBe(expected)
  }
})

test('condensed renders images as links and restricts math size commands', () => {
  const images = commonParser()

  expect(
    view
      .prepare(images.parse('![alt](https://example.test/a.png)'))
      .renderCondensed()
  ).toBe('<a href="https://example.test/a.png" data-is-image>alt</a>')

  expect(
    view.prepare(parser.parse('$\\Huge x$')).renderCondensed()
  ).not.toMatch(/size11|katex-display/)

  expect(view.prepare(parser.parse('$$x$$')).renderCondensed()).not.toMatch(
    /katex-block|katex-display/
  )

  expect(view.prepare(parser.parse('$$x$$')).renderStandard()).toMatch(
    /katex-block/
  )
})

test('attachment spacing checks the complete AST instead of its final source line', () => {
  expect(
    view.prepare(parser.parse('本文\n' + file)).endsWithStandaloneLink
  ).toBe(true)

  expect(
    view.prepare(parser.parse('本文\n<' + file + '>')).endsWithStandaloneLink
  ).toBe(false)

  expect(
    view.prepare(parser.parse('本文 ' + file)).endsWithStandaloneLink
  ).toBe(false)
  expect(
    view.prepare(parser.parse('~~~\n' + file)).endsWithStandaloneLink
  ).toBe(false)

  expect(
    view.prepare(parser.parse('!!' + file + '!!')).endsWithStandaloneLink
  ).toBe(false)

  expect(
    view.prepare(parser.parse('[' + file + '](' + file + ')'))
      .endsWithStandaloneLink
  ).toBe(false)
})

test('a prepared message shares link decisions and preserves repeated links', () => {
  let calls = 0
  let allowed = true
  const messages = createMessageView({
    origin,
    renderers: createMessageRenderers({
      links: {
        validate() {
          calls++
          return allowed
        }
      }
    })
  })

  const document = parser.parse(`[first](${file})\n${file}`)
  const prepared = messages.prepare(document)

  allowed = false
  const rejected = messages.prepare(document)

  expect(rejected.resourceLinks).toEqual([])
  expect(rejected.endsWithStandaloneLink).toBe(false)
  expect(rejected.renderStandard()).not.toContain('<a ')
  expect(rejected.renderCondensed()).not.toContain('<a ')

  expect(prepared.resourceLinks).toEqual([
    { type: 'file', id: fileId },
    { type: 'file', id: fileId }
  ])
  expect(prepared.endsWithStandaloneLink).toBe(true)
  expect(prepared.renderStandard()).toContain('>first</a>')
  expect(prepared.renderCondensed()).toContain('href="' + file + '"')
  expect(calls).toBe(2)
})

test('the prepared view chooses a trailing suffix without changing its resources', () => {
  const document = parser.parse('本文\n' + file + '\n' + quote)
  const message = view.prepare(document)

  for (const render of [message.renderStandard, message.renderCondensed]) {
    const keep = render({ omitTrailingLinks: [] })
    expect(keep).toContain('href="' + file + '"')
    expect(keep).toContain('href="' + quote + '"')
    expect(render({ omitTrailingLinks: ['file'] })).toBe(keep)

    const filesOnly = render({ omitTrailingLinks: ['message'] })
    expect(filesOnly).toContain('href="' + file + '"')
    expect(filesOnly).not.toContain('href="' + quote + '"')
    expect(render()).not.toContain('<a ')
  }

  expect(message.resourceLinks).toHaveLength(2)
  expect(renderers.standard.render(document)).toBe(
    message.renderStandard({ omitTrailingLinks: [] })
  )
})

test('trailing choices stop at another card type or an ordinary URL', () => {
  const external = 'https://example.org/page'
  const source = [file, external, quote, file, file].join('\n')
  const prepared = view.prepare(parser.parse(source))

  for (const render of [prepared.renderStandard, prepared.renderCondensed]) {
    const links = (markup: string) =>
      Array.from(markup.matchAll(/href="([^"]+)"/g), match => match[1])

    expect(links(render())).toEqual([file, external])
    expect(links(render({ omitTrailingLinks: ['file'] }))).toEqual([
      file,
      external,
      quote
    ])
    expect(links(render({ omitTrailingLinks: ['message'] }))).toEqual([
      file,
      external,
      quote,
      file,
      file
    ])
    expect(render({ omitTrailingLinks: ['message', 'file', 'file'] })).toBe(
      render()
    )
  }

  expect(prepared.resourceLinks).toHaveLength(5)
})

test('only standalone trailing card links and their preceding breaks are omitted', () => {
  for (const [url, card] of [
    [file, { type: 'file', id: fileId }],
    [quote, { type: 'message', id: messageId }]
  ] as const) {
    const inline = parser.parse('本文 ' + url)
    const inlineMessage = view.prepare(inline)

    expect(inlineMessage.endsWithStandaloneLink).toBe(false)
    expect(inlineMessage.resourceLinks).toEqual([card])

    for (const render of ['renderStandard', 'renderCondensed'] as const) {
      expect(inlineMessage[render]()).toContain('href="' + url + '"')
    }

    for (const separator of ['\n', '  \n', '\\\n']) {
      const document = parser.parse('本文' + separator + url)
      const prepared = view.prepare(document)

      expect(prepared.endsWithStandaloneLink).toBe(true)
      expect(prepared.renderStandard()).toBe('<p>本文</p>\n')
      expect(prepared.renderCondensed()).toBe('本文')
      expect(prepared.resourceLinks).toEqual([card])
    }
  }
})

test('trailing card omission stops at the first line containing other content', () => {
  for (const prefix of [
    '本文 ' + file,
    file + ' ' + quote,
    '[資料](' + file + ')'
  ]) {
    const inline = view.prepare(parser.parse(prefix))
    const prepared = view.prepare(parser.parse(prefix + '\n' + quote))

    expect(prepared.endsWithStandaloneLink).toBe(true)

    for (const render of ['renderStandard', 'renderCondensed'] as const) {
      expect(prepared[render]()).toBe(inline[render]())
      expect(prepared[render]()).toContain('href="' + file + '"')
    }
  }

  const document = parser.parse('本文  \n' + file + '\\\n' + quote)
  const prepared = view.prepare(document)

  expect(prepared.renderStandard()).toBe('<p>本文</p>\n')
  expect(prepared.renderCondensed()).toBe('本文')
})

test('message outputs share each decision for one parse, including nested compositions and syntax', () => {
  let allowed = true
  const calls: string[] = []
  const renderers = createMessageRenderers({
    links: {
      validate(url) {
        calls.push(url)
        return allowed
      }
    },
    serialize: markup => ({ markup })
  })

  const view = createMessageView({ origin, renderers })
  const omit: ('file' | 'message')[] = []
  const visible = view.standard({ omitTrailingLinks: omit })
  omit.push('file')

  using parser = grammar.withOutput(
    combine({
      normal: view.standard(),
      preview: view.condensed(),
      full: renderers.standard.output,
      visible,
      detail: combine({
        links: view.resourceLinks,
        trailing: view.endsWithStandaloneLink,
        syntax: ast.withSyntax()
      }),
      again: visible.map(value => value)
    })
  )
  const source = '[first](' + file + ')\n' + file
  const first = parser.parse(source)

  expect(first.detail.links).toHaveLength(2)
  expect(first.detail.trailing).toBe(true)
  expect(first.detail.syntax.source.text).toBe(source)
  expect(first.normal.markup).toContain('>first</a>')
  expect(first.normal.markup).not.toContain('<br>')
  expect(first.preview.markup).toContain('[[添付ファイル]]')
  expect(first.visible.markup).toContain('<br>')
  expect(first.full).toEqual(first.visible)
  expect(first.again).toBe(first.visible)
  expect(calls).toEqual([file])

  allowed = false
  const second = parser.parse(source)
  expect(second.detail.links).toEqual([])
  expect(second.detail.trailing).toBe(false)
  expect(second.normal.markup).not.toContain('<a ')
  expect(second.preview.markup).not.toContain('<a ')
  expect(calls).toEqual([file, file])
})

test('shared decorators survive view replacements and configure once', () => {
  let calls = 0
  const shared = defineRenderPlugin(handlers => {
    calls++
    handlers.wrap(definitions.Strong, (_, ctx, next) =>
      ctx.element('b', {}, next())
    )
    handlers.replace(definitions.Strong, () => 'shared')
  })
  const pair = createMessageRenderers({
    plugins: {
      shared: [shared],
      condensed: [
        defineRenderPlugin(handlers =>
          handlers.replace(definitions.Strong, () => 'compact')
        )
      ]
    }
  })

  const document = parser.parseInline('**x**')
  expect(pair.standard.render(document)).toBe('<b>shared</b>')
  expect(pair.condensed.render(document)).toBe('<b>compact</b>')
  expect(calls).toBe(1)
})

test('one renderer pair can serve several origins with independent message analysis', () => {
  const shared = defineRenderPlugin(handlers => {
    handlers.replace(definitions.Strong, (_, ctx) => ctx.renderChildren())
  })
  const pair = createMessageRenderers({
    plugins: {
      shared: [shared],
      standard: [
        defineRenderPlugin(handlers =>
          handlers.wrap(definitions.Strong, (_, ctx, next) =>
            ctx.element('b', {}, next())
          )
        )
      ],
      condensed: [
        defineRenderPlugin(handlers =>
          handlers.wrap(definitions.Strong, (_, ctx, next) =>
            ctx.element('i', {}, next())
          )
        )
      ]
    }
  })

  const own = createMessageView({ origin, renderers: pair })
  const foreign = createMessageView({
    origin: 'https://other.example',
    renderers: pair
  })
  const document = parser.parse('**test**\n' + file)

  expect(own.prepare(document).renderStandard()).toBe('<p><b>test</b></p>\n')
  expect(own.prepare(document).renderCondensed()).toBe('<i>test</i>')
  expect(foreign.prepare(document).resourceLinks).toEqual([
    {
      type: 'url',
      form: 'linkify',
      destination: { kind: 'absolute', url: file }
    }
  ])
  expect(pair.standard.render(document)).toContain(file)
})

test('card omission preserves paragraph boundaries and distinguishes intentional line breaks', () => {
  for (const [source, standard, condensed] of [
    [file, '<p></p>\n', ''],
    ['text\n\n' + file, '<p>text</p>\n<p></p>\n', 'text '],
    ['text  \n' + file, '<p>text</p>\n', 'text']
  ] as const) {
    const prepared = view.prepare(parser.parse(source))

    expect(prepared.renderStandard()).toBe(standard)
    expect(prepared.renderCondensed()).toBe(condensed)
    expect(prepared.renderStandard({ omitTrailingLinks: [] })).toContain(file)
  }
})

test('a standalone HTML output serializes the complete document once', () => {
  const markup: string[] = []
  const renderer = createHtmlRenderer({
    serialize(html) {
      markup.push(html)
      return { html }
    }
  })
  using parser = grammar.withOutput(
    combine({ one: renderer.output, two: renderer.output })
  )
  const result = parser.parseInline('**hi** &')
  expect(result.one).toBe(result.two)
  expect(result.one.html).toBe('<strong>hi</strong> &amp;')
  expect(markup).toEqual([result.one.html])
})
