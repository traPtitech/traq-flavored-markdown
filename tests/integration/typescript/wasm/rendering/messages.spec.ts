import { parseResourceLink } from '@traq-flavored-markdown/profile-traq/messages'
import { expect, test } from 'bun:test'

import {
  createHtmlRenderer,
  createMessageView,
  schema,
  withDefaultAdapters
} from '../../../../support/traq-markdown.ts'
import { commonParser, parser } from './setup.js'

const origin = 'https://q.example.test',
  fileId = '00000000-0000-0000-0000-000000000001',
  messageId = '00000000-0000-0000-0000-000000000002'

const file = origin + '/files/' + fileId,
  quote = origin + '/messages/' + messageId

const view = createMessageView(withDefaultAdapters({ origin }))

test('image alt projects the same child replacements and omissions as a link label', () => {
  const document = parser.parseInline('![a **b** c](https://trap.jp/)')
  const image = document.children[0]!
  const [first, strong] = image.children
  const plan = {
    childText: new Map([[strong!, '<&>']]),
    omittedNodes: new Set([first!])
  }

  const allowed = createHtmlRenderer({ images: { validate: () => true } })
  const blocked = createHtmlRenderer({ images: { validate: () => false } })

  expect(allowed.render(document, plan)).toContain('alt="&lt;&amp;&gt; c"')
  expect(blocked.render(document, plan)).toContain(
    '<strong>&lt;&amp;&gt;</strong> c'
  )
  expect(
    allowed.render(document, { childText: new Map([[image, 'a&b']]) })
  ).toContain('alt="a&amp;b"')
  expect(allowed.render(document)).toContain('alt="a b c"')
})

test('message renderers keep telephone links and preserve rejected link labels', () => {
  for (const renderer of [view.renderStandard, view.renderCondensed]) {
    expect(
      renderer(parser.parse('[090-1234-5678](tel:+819012345678)'))
    ).toContain('href="tel:+819012345678"')

    expect(renderer(parser.parse('<hoge:hoge>'))).toContain('hoge:hoge')

    expect(renderer(parser.parse('a <em>b</em>'))).toContain(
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

  expect(view.renderStandard(parser.parse(file + '/extra'))).toContain(
    file + '/extra'
  )
})

test('message views share the original tree and use the current link policy', () => {
  const document = parser.parse('本文\n' + file + '\n' + quote)
  const snapshot = structuredClone(document.children)

  expect(Object.keys(view).sort()).toEqual([
    'endsWithStandaloneLink',
    'prepare',
    'renderCondensed',
    'renderStandard',
    'renderer',
    'resourceLinks'
  ])

  expect(view.renderStandard(document)).toBe('<p>本文</p>\n')
  expect(view.renderCondensed(document)).toBe('本文')
  expect(view.endsWithStandaloneLink(document)).toBe(true)
  expect(view.resourceLinks(document)).toEqual([
    { type: 'file', id: fileId },
    { type: 'message', id: messageId }
  ])
  expect(document.children).toEqual(snapshot)

  let allow = true
  const renderer = createMessageView({
    origin,
    links: { validate: () => allow }
  })
  expect(renderer.resourceLinks(document)).toEqual(view.resourceLinks(document))
  expect(renderer.renderStandard(document)).toBe('<p>本文</p>\n')

  allow = false
  expect(renderer.resourceLinks(document)).toEqual([])
  expect(renderer.endsWithStandaloneLink(document)).toBe(false)
  expect(renderer.renderStandard(document)).toContain(file)
  expect(renderer.renderCondensed(document)).toContain(quote)
  expect(view.renderStandard(document)).toBe('<p>本文</p>\n')

  expect(view.renderStandard(parser.parse(file + '\n\n' + quote))).toContain(
    file
  )
})

test('scheme-relative URLs share HTTPS card and resource-label behavior', () => {
  const relativeFile = file.replace('https:', '')
  const document = parser.parse('本文\n' + relativeFile)

  expect(view.renderStandard(document)).toBe('<p>本文</p>\n')
  expect(view.renderCondensed(document)).toBe('本文')
  expect(view.resourceLinks(document)).toEqual([{ type: 'file', id: fileId }])

  for (const render of [view.renderStandard, view.renderCondensed]) {
    expect(render(parser.parse('本文 ' + relativeFile + ' 続き'))).toContain(
      'href="' + file + '"'
    )
  }

  expect(
    view.renderStandard(parser.parse('[資料](' + relativeFile + ')'))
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
  const resourceLinks = view.resourceLinks(parser.parse(source))

  expect(resourceLinks).toEqual(
    cases.map(([, form, kind, url]) => ({
      type: 'url',
      form,
      destination: { kind, url }
    }))
  )

  for (const source of ['trap.jp', '//trap.jp']) {
    const document = parser.parse(source)

    expect(view.renderStandard(document), source).toContain(`href="${url}"`)
    expect(view.endsWithStandaloneLink(document), source).toBe(
      source.startsWith('//')
    )
  }
})

test('bare traQ resource URLs remain inline links', () => {
  const resourceOrigin = 'https://q.trap.jp'
  const url = resourceOrigin + '/files/' + fileId
  const document = parser.parse(url.slice('https://'.length))
  const renderer = createMessageView(
    withDefaultAdapters({ origin: resourceOrigin })
  )

  expect(renderer.renderStandard(document)).toContain(`href="${url}"`)
  expect(renderer.resourceLinks(document)).toEqual([])
  expect(renderer.endsWithStandaloneLink(document)).toBe(false)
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

  expect(view.resourceLinks(parser.parse(source))).toEqual([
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
    expect(view.resourceLinks(parser.parse(source))).toEqual([])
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
    createMessageView({ origin: origin + '///' }).resourceLinks(
      parser.parse(file)
    )
  ).toEqual([{ type: 'file', id: fileId }])
})

test('condensed labels retained card links without removing explicit labels from message content', () => {
  const document = parser.parse('[資料](' + file + ') ' + quote + ' 続き')
  expect(view.renderStandard(document)).toMatch(/>資料<\/a>/)
  const text = view.renderCondensed(document)
  expect(text).toMatch(/>\[\[添付ファイル\]\]<\/a>/)
  expect(text).toMatch(/>\[\[引用メッセージ\]\]<\/a> 続き/)
  expect(view.renderCondensed(parser.parse(file))).toBe('')

  expect(view.renderStandard(parser.parse('<' + file + '>'))).toMatch(/<a /)
})

test('condensed preserves explicit quote links and their labels', () => {
  for (const source of [
    '[AAA](' + quote + ')',
    '[**AAA**](' + quote + ')',
    '[AAA][quote]\n\n[quote]: ' + quote,
    '<' + quote + '>'
  ]) {
    const document = parser.parse(source)
    const html = view.renderCondensed(document)

    expect(html).toMatch(/<a /)
    expect(html).not.toMatch(/\[\[引用メッセージ\]\]/)

    expect(html).toBe(view.renderStandard(document).trim().slice(3, -4))

    expect(view.resourceLinks(document)).toEqual([
      { type: 'message', id: messageId }
    ])
  }
})

test('traQ condensed flattens full-document block structure and break nodes', () => {
  expect(
    view.renderCondensed(
      schema.withUnknownNodes().createDocument({
        source: '<unknown>',
        children: [{ kind: 'custom', span: { start: 0, end: 9 }, data: {} }]
      })
    )
  ).toBe('&lt;unknown&gt;')

  for (const [source, expected] of [
    ['a\nb', 'a b'],
    ['a  \nb', 'a b'],
    ['a\n\nb', 'a b'],
    ['# heading\n\ntext', '# heading text'],
    ['- one\n- two', '- one - two'],
    ['> quote\n> next', '> quote next'],
    ['| a | b |\n| - | - |\n| c | d |', '| a | b | | c | d |'],
    ['```\na\nb\n```', '<code>a\nb\n</code>']
  ] as const) {
    expect(view.renderCondensed(parser.parse(source))).toBe(expected)
  }

  expect(view.renderStandard(parser.parse('a\nb'))).toMatch(/<br>/)

  expect(view.renderCondensed(parser.parse('a\n\n\n\nb'))).not.toMatch(/<br>/)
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
    expect(view.renderCondensed(parser.parse(source))).toBe(expected)
  }
})

test('condensed renders images as links and restricts math size commands', () => {
  const images = commonParser()

  expect(
    view.renderCondensed(images.parse('![alt](https://example.test/a.png)'))
  ).toBe('<a href="https://example.test/a.png" data-is-image>alt</a>')

  expect(view.renderCondensed(parser.parse('$\\Huge x$'))).not.toMatch(
    /size11|katex-display/
  )

  expect(view.renderCondensed(parser.parse('$$x$$'))).not.toMatch(
    /katex-block|katex-display/
  )

  expect(view.renderStandard(parser.parse('$$x$$'))).toMatch(/katex-block/)
})

test('attachment spacing checks the complete AST instead of its final source line', () => {
  expect(view.endsWithStandaloneLink(parser.parse('本文\n' + file))).toBe(true)

  expect(
    view.endsWithStandaloneLink(parser.parse('本文\n<' + file + '>'))
  ).toBe(false)

  expect(view.endsWithStandaloneLink(parser.parse('本文 ' + file))).toBe(false)
  expect(view.endsWithStandaloneLink(parser.parse('~~~\n' + file))).toBe(false)

  expect(view.endsWithStandaloneLink(parser.parse('!!' + file + '!!'))).toBe(
    false
  )

  expect(
    view.endsWithStandaloneLink(parser.parse('[' + file + '](' + file + ')'))
  ).toBe(false)
})

test('a prepared message shares link decisions and preserves repeated links', () => {
  let calls = 0
  let allowed = true
  const messages = createMessageView({
    origin,
    links: {
      validate() {
        calls++
        return allowed
      }
    }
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
  expect(view.renderer.render(document)).toBe(
    message.renderStandard({ omitTrailingLinks: [] })
  )
})

test('only standalone trailing card links and their preceding breaks are omitted', () => {
  for (const [url, card] of [
    [file, { type: 'file', id: fileId }],
    [quote, { type: 'message', id: messageId }]
  ] as const) {
    const inline = parser.parse('本文 ' + url)
    expect(view.endsWithStandaloneLink(inline)).toBe(false)
    expect(view.resourceLinks(inline)).toEqual([card])

    for (const render of [view.renderStandard, view.renderCondensed]) {
      expect(render(inline)).toContain('href="' + url + '"')
    }

    for (const separator of ['\n', '  \n', '\\\n']) {
      const document = parser.parse('本文' + separator + url)
      expect(view.endsWithStandaloneLink(document)).toBe(true)
      expect(view.renderStandard(document)).toBe('<p>本文</p>\n')
      expect(view.renderCondensed(document)).toBe('本文')
      expect(view.resourceLinks(document)).toEqual([card])
    }
  }
})

test('trailing card omission stops at the first line containing other content', () => {
  for (const prefix of [
    '本文 ' + file,
    file + ' ' + quote,
    '[資料](' + file + ')'
  ]) {
    const inline = parser.parse(prefix)
    const document = parser.parse(prefix + '\n' + quote)

    expect(view.endsWithStandaloneLink(document)).toBe(true)

    for (const render of [view.renderStandard, view.renderCondensed]) {
      expect(render(document)).toBe(render(inline))
      expect(render(document)).toContain('href="' + file + '"')
    }
  }

  const document = parser.parse('本文  \n' + file + '\\\n' + quote)
  expect(view.renderStandard(document)).toBe('<p>本文</p>\n')
  expect(view.renderCondensed(document)).toBe('本文')
})
