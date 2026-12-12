import { fileURLToPath } from 'node:url'

import { expect, test } from 'bun:test'
import { compile } from 'sass'

test('the traQ theme supplies base layout and compact stamp overrides', () => {
  const css = compile(
    fileURLToPath(new URL('../styles/index.scss', import.meta.url))
  ).css

  expect(css).toContain('.markdown-body')
  expect(css).not.toContain('.spoiler')
  expect(css).not.toContain('.katex-block')

  expect(css).toContain(
    '--tfm-stamp-large-size: var(--tfm-stamp-normal-size, 24px)'
  )

  expect(css).toContain(
    '--tfm-stamp-ex-large-size: var(--tfm-stamp-normal-size, 24px)'
  )

  expect(css).toContain('var(--tfm-table-tr-background-color2, #f6f8fa)')
  expect(css).not.toContain('rotate(0.03deg)')
})
