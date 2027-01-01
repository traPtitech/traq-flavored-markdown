import { expect, test } from 'bun:test'

import {
  createHtmlRenderer,
  createMessageRenderers,
  createMessageView
} from '../../../../support/traq-markdown.ts'
import { parser } from './setup.js'

test('bare URLs balance parentheses and trim terminal tildes while preserving identifier suffixes', () => {
  const view = createHtmlRenderer()

  for (const [source, destination, formatting] of [
    ['~~https://example.test/a~~', 'https://example.test/a', '<s>'],
    ['~~\\https://example.test/a~~', 'https://example.test/a', '<s>'],
    ['~~<https://example.test/a~~>~~', 'https://example.test/a~~', '<s>'],
    ['[label](https://example.test/a~)', 'https://example.test/a~', 'label'],
    ['https://example.test/a_(b', 'https://example.test/a_', '(b'],
    ['https://example.test/a_(b))', 'https://example.test/a_(b)', ')'],
    ['https://example.test/a_(b))+ok', 'https://example.test/a_(b)', ')+ok'],
    ['word-https://example.test/a', 'https://example.test/a', 'word-'],
    [
      'https://example.test/__name__/end',
      'https://example.test/__name__/end',
      ''
    ],
    ['https://example.test/__name__', 'https://example.test/__name__', '']
  ] as const) {
    const html = view.render(parser.parseInline(source))
    expect(html, source).toContain(`href="${destination}"`)
    expect(html, source).toContain(formatting)
    expect(html.match(/<a\b/g)?.length, source).toBe(1)
  }

  expect(view.render(parser.parseInline('wordhttps://example.test/a'))).toBe(
    'wordhttps://example.test/a'
  )

  expect(
    view.render(parser.parseInline('[https://example.test/__name__]'))
  ).toBe('[https://example.test/<strong>name</strong>]')
})

test('bare URL boundaries preserve surrounding prose and explicit links retain the complete URL', () => {
  const view = createHtmlRenderer()

  const link = (href: string, label = href) =>
    `<a href="${href}" target="_blank" rel="nofollow noopener noreferrer">${label}</a>`

  for (const [source, expected] of [
    [
      'hogehoge(https://example.test/a)fugafuga',
      'hogehoge(' + link('https://example.test/a') + ')fugafuga'
    ],
    [
      'hogehoge(https://example.test)fugafuga',
      'hogehoge(' + link('https://example.test') + ')fugafuga'
    ],
    [
      'hogehoge(https://example.test/a_(b))fugafuga',
      'hogehoge(' + link('https://example.test/a_(b)') + ')fugafuga'
    ],
    [
      '説明(//example.test/a_(b(c)))続き',
      '説明(' +
        link('https://example.test/a_(b(c))', '//example.test/a_(b(c))') +
        ')続き'
    ],
    [
      'https://en.wikipedia.org/wiki/Function_(mathematics)',
      link('https://en.wikipedia.org/wiki/Function_(mathematics)')
    ],
    [
      'https://ja.wikipedia.org/wiki/関数_(数学)',
      link(
        'https://ja.wikipedia.org/wiki/%E9%96%A2%E6%95%B0_(%E6%95%B0%E5%AD%A6)',
        'https://ja.wikipedia.org/wiki/関数_(数学)'
      )
    ],
    ['https://example.test/a(b(c))', link('https://example.test/a(b(c))')],
    ['https://example.test/a(b)c(d', link('https://example.test/a(b)c') + '(d'],
    ['https://example.test/a(b(c)', link('https://example.test/a') + '(b(c)'],
    ['https://example.test/a)b(c)', link('https://example.test/a') + ')b(c)'],
    [
      '説明(//example.test/a_)続き',
      '説明(' + link('https://example.test/a_', '//example.test/a_') + ')続き'
    ],
    [
      'https://example.test/?id=token_',
      link('https://example.test/?id=token_')
    ],
    ['https://example.test/#token-', link('https://example.test/#token-')],
    [
      'https://example.test/~user/page',
      link('https://example.test/~user/page')
    ],
    ['https://example.test/a_~~', link('https://example.test/a_') + '~~'],
    ['<https://example.test/a(b)~_->', link('https://example.test/a(b)~_-')],
    ['<https://example.test/a(b>', link('https://example.test/a(b')],
    ['<https://example.test/a)b>', link('https://example.test/a)b')],
    [
      '[label](<https://example.test/a(b>)',
      link('https://example.test/a(b', 'label')
    ],
    [
      '<//example.test/a(b)~_->',
      link('https://example.test/a(b)~_-', '//example.test/a(b)~_-')
    ],
    [
      '[label](https://example.test/a_(b))',
      link('https://example.test/a_(b)', 'label')
    ],
    [
      '~~<https://example.test/a~>~~',
      '<s>' + link('https://example.test/a~') + '</s>'
    ],
    [
      '_<https://example.test/a_>_',
      '<em>' + link('https://example.test/a_') + '</em>'
    ],
    ['_https://example.test/a_', '_' + link('https://example.test/a_')]
  ] as const) {
    expect(view.render(parser.parseInline(source)), source).toBe(expected)
  }
})

test('each URL policy is shared across views and applies only to its own use', () => {
  const url = 'https://assets.example.test/shared'
  const reference =
    '!{"type":"channel","raw":"#general","id":"00000000-0000-0000-0000-000000000001"}'
  const links: string[] = []
  const images: string[] = []
  const stamps: string[] = []
  const attributes = { target: 'frame' }
  const labels = { image: '<photo>' }
  const renderers = createMessageRenderers({
    labels,
    links: {
      validate(destination) {
        links.push(destination)
        return true
      },
      attributes
    },
    images: {
      validate(destination) {
        images.push(destination)
        return false
      }
    },
    references: { resolve: () => ({ href: url, label: 'channel' }) },
    stamps: {
      resolve: () => ({ url }),
      validateUrl(destination) {
        stamps.push(destination)
        return true
      }
    }
  })
  const view = createMessageView({
    origin: 'https://q.example.test',
    renderers
  })
  attributes.target = 'changed'
  labels.image = 'changed'

  const source =
    '[page](' + url + ') ![](' + url + ' "title") ' + reference + ' :wave:'
  const message = view.prepare(parser.parse(source))
  const condensed = message.renderCondensed()
  expect(images).toEqual([])

  const standard = message.renderStandard()

  for (const markup of [standard, condensed]) {
    expect(markup).toContain('<a href="' + url + '" target="frame">page</a>')
    expect(markup).toContain(
      '<a href="' + url + '" class="message-channel-link">channel</a>'
    )
    expect(markup).toContain('src="' + url + '"')
  }

  expect(standard).toContain('title="title" target="frame">&lt;photo&gt;</a>')
  expect(condensed).toContain('title="title" data-is-image>&lt;photo&gt;</a>')
  expect(links).toEqual([url])
  expect(images).toEqual([url])
  expect(stamps).toEqual([url])
})

test('image policy choices are exclusive at runtime', () => {
  expect(() =>
    createHtmlRenderer({
      // @ts-expect-error A JavaScript host can supply conflicting choices.
      images: { validate: () => true, domains: [] }
    })
  ).toThrow(/images.validate.*images.domains/)
})

test('custom image domains are captured and apply only to HTTPS image sources', () => {
  const domains = ['assets.example.test']
  const renderer = createHtmlRenderer({ images: { domains } })
  domains[0] = 'trap.jp'

  for (const [url, allowed] of [
    ['https://assets.example.test/x', true],
    ['http://assets.example.test/x', false],
    ['https://trap.jp/x', false],
    ['https://sub.assets.example.test/x', false]
  ] as const) {
    const markup = renderer.render(parser.parseInline('![label](' + url + ')'))
    expect(markup.startsWith('<img '), url).toBe(allowed)
  }
})

test('fallback image labels retain formatting and resolved references without nested links', () => {
  const image = 'https://example.test/image.png'
  const page = 'https://example.test/page'

  const reference =
    '!{"type":"channel","raw":"#general","id":"00000000-0000-0000-0000-000000000001"}'

  const label =
    '**bold** *em* ~~strike~~ `code` [child](https://child.test) ' + reference

  const views = createMessageView({
    origin: 'https://q.example.test',
    renderers: createMessageRenderers({
      images: { validate: () => false },
      references: {
        resolve: () => ({ href: '#channel', label: '#resolved<&' })
      }
    })
  })

  for (const source of [
    `![${label}](${image})`,
    `[![${label.replace('[child](https://child.test)', 'child')}](${image})](${page})`
  ]) {
    const document = parser.parse(source)
    const snapshot = structuredClone(document.children)

    const message = views.prepare(document)

    for (const html of [message.renderStandard(), message.renderCondensed()]) {
      expect(html).toContain('<strong>bold</strong>')
      expect(html).toContain('<em>em</em>')
      expect(html).toContain('<s>strike</s>')
      expect(html).toContain('<code>code</code>')
      expect(html).toContain('#resolved&lt;&amp;')
      expect(html).not.toContain('type')
      expect(html).not.toContain('href="https://child.test"')
      expect(html).not.toContain('href="#channel"')
      expect(html.match(/<a\b/g)?.length).toBe(1)
      expect(html).toContain(`href="${source.startsWith('[!') ? page : image}"`)
    }

    expect(document.children).toEqual(snapshot)
  }

  expect(
    createHtmlRenderer({ images: { validate: () => true } }).render(
      parser.parseInline('![**bold** `code`](https://example.test/image.png)')
    )
  ).toContain('alt="bold code"')
})

test('rejected destinations retain readable formatted labels', () => {
  const view = createHtmlRenderer({ images: { validate: () => false } })

  for (const destination of [
    'javascript:alert(1)',
    'spotify:track:123',
    'file:///tmp/file'
  ]) {
    expect(view.render(parser.parseInline(`[**label**](${destination})`))).toBe(
      '<strong>label</strong>'
    )
  }

  expect(
    view.render(parser.parseInline('![image](blob:https://example.test/id)'))
  ).toBe('image')
})

test('images without a usable destination render their formatted labels in message views', () => {
  const views = createMessageView({
    origin: 'https://q.example.test',
    renderers: createMessageRenderers()
  })

  for (const [source, label] of [
    ['![]()', ''],
    ['![**Uploading**]()', '<strong>Uploading</strong>'],
    ['![](blob:https://example.test/id)', '']
  ] as const) {
    const message = views.prepare(parser.parse(source))

    expect(message.renderStandard()).toBe(`<p>${label}</p>\n`)
    expect(message.renderCondensed()).toBe(label)
  }
})

test('image links without alt text receive a label in both message views', () => {
  const views = createMessageView({
    origin: 'https://q.example.test',
    renderers: createMessageRenderers()
  })
  const image = 'https://unlisted.test/image.png'
  const page = 'https://example.test/page'
  const attributes = ' target="_blank" rel="nofollow noopener noreferrer"'

  for (const source of [`![](${image})`, `![ ](${image})`]) {
    const message = views.prepare(parser.parse(source))

    expect(message.renderStandard()).toBe(
      `<p><a href="${image}"${attributes}>[[画像]]</a></p>\n`
    )
    expect(message.renderCondensed()).toBe(
      `<a href="${image}" data-is-image>[[画像]]</a>`
    )
  }

  const message = views.prepare(parser.parse(`[![](${image})](${page})`))

  expect(message.renderStandard()).toBe(
    `<p><a href="${page}"${attributes}>[[画像]]</a></p>\n`
  )
  expect(message.renderCondensed()).toBe(
    `<a href="${page}"${attributes}>[[画像]]</a>`
  )
})
