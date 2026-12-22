import type { Locator } from '@playwright/test'

import { type EditorElement, caret, expect, test } from './support.js'

const firstReference = '[[task:17]]'
const secondReference = '[[task:28]]'
const longReference = '[[task:42]]'

// Editor offsets count each reference as one position.
const expectSelection = async (
  input: Locator,
  anchor: number,
  head = anchor
) => {
  await expect.poll(() => caret(input)).toMatchObject({ anchor, head })
}

const selectOffset = async (input: Locator, offset: number) => {
  await input.focus()
  await input.evaluate((element: EditorElement, offset) => {
    element.editor.commands.setTextSelection(offset + 1)
  }, offset)
  await expectSelection(input, offset)
}

for (const markdown of [false, true]) {
  test(`moves between the starts of reference-only lines with Markdown ${markdown}`, async ({
    input,
    load,
    page
  }) => {
    await load({ text: `${firstReference}\n${firstReference}`, markdown })
    await selectOffset(input, 0)

    await input.press('ArrowDown')
    await expectSelection(input, 2)
    const separator = input.locator('.markdown-editor-vertical-caret')
    const secondReference = input.locator('.reference-token').last()
    const [boundary, token] = await Promise.all([
      separator.boundingBox(),
      secondReference.boundingBox()
    ])
    expect(boundary!.x).toBeCloseTo(token!.x)
    expect(boundary!.y).toBeGreaterThanOrEqual(token!.y)
    expect(boundary!.y).toBeLessThanOrEqual(token!.y + token!.height)

    await input.press('ArrowUp')
    await expectSelection(input, 0)

    await input.press('ArrowDown')
    await input.press('x')
    await expect(page.getByTestId('source')).toHaveJSProperty(
      'textContent',
      `${firstReference}\nx${firstReference}`
    )
  })
}

test('keeps the selection anchor when extending and reversing across a reference', async ({
  input,
  load,
  page
}) => {
  await load({ text: `${firstReference}\n${secondReference}`, markdown: true })
  await selectOffset(input, 0)

  await input.press('Shift+ArrowDown')
  await expectSelection(input, 0, 2)
  await input.press('Shift+ArrowUp')
  await expectSelection(input, 0)

  await input.press('Shift+ArrowDown')
  await input.press('x')
  await expect(page.getByTestId('source')).toHaveJSProperty(
    'textContent',
    `x${secondReference}`
  )
})

test('moves through empty lines before and after a reference-only line', async ({
  input,
  load,
  page
}) => {
  const text = `${firstReference}\n\n${secondReference}\n`
  await load({ text, markdown: true })
  await selectOffset(input, 0)

  for (const offset of [2, 3, 5]) {
    await input.press('ArrowDown')
    await expectSelection(input, offset)
  }

  await input.press('x')
  await expect(page.getByTestId('source')).toHaveJSProperty(
    'textContent',
    `${text}x`
  )
})

test('moves to the matching boundary between adjacent references', async ({
  input,
  load,
  page
}) => {
  const firstLine = `${firstReference}${secondReference}${longReference}`
  const secondLine = `${firstReference}${secondReference}${firstReference}`
  await load({ text: `${firstLine}\n${secondLine}`, markdown: true })
  await selectOffset(input, 2)

  await input.press('ArrowDown')
  await expectSelection(input, 6)
  await input.press('x')
  await expect(page.getByTestId('source')).toHaveJSProperty(
    'textContent',
    `${firstLine}\n${firstReference}${secondReference}x${firstReference}`
  )
})

test('moves across a wrapped reference via its first and last visual lines', async ({
  input,
  load,
  page
}) => {
  const text = `up\n${longReference}\nlow`
  await page.addStyleTag({
    content: '[data-tfm-editor] { font-family: monospace; width: 6ch; }'
  })
  await load({ text, markdown: true })
  const fragments = await input
    .locator('.reference-token')
    .evaluate(element => {
      return Array.from(element.getClientRects()).filter(rect => rect.width > 0)
        .length
    })
  expect(fragments).toBeGreaterThan(2)
  await selectOffset(input, 0)

  for (const offset of [3, 4, 5]) {
    await input.press('ArrowDown')
    await expectSelection(input, offset)
  }

  for (const offset of [4, 3, 0]) {
    await input.press('ArrowUp')
    await expectSelection(input, offset)
  }
})

test('keeps an adjacent reference when typing after vertical movement from text', async ({
  input,
  load,
  page
}) => {
  const line = 'abcdefghijklmno'
  await page.addStyleTag({
    content: '[data-tfm-editor] { font-family: monospace; }'
  })
  await load({ text: `${line}\n${firstReference}\n${line}`, markdown: true })
  await selectOffset(input, 8)

  await input.press('ArrowDown')
  await expectSelection(input, line.length + 1)
  await input.press('x')
  await expect(page.getByTestId('source')).toHaveJSProperty(
    'textContent',
    `${line}\nx${firstReference}\n${line}`
  )
})

test('retains the column across a reference line with no insertion point at that column', async ({
  input,
  load,
  page
}) => {
  const line = 'abcdefghijklmno'
  await page.addStyleTag({
    content: '[data-tfm-editor] { font-family: monospace; }'
  })
  await load({ text: `${line}\n${firstReference}\n${line}` })
  await selectOffset(input, 8)

  await input.press('ArrowDown')
  await expectSelection(input, line.length + 1)
  await input.press('Shift+ArrowDown')
  await expectSelection(input, line.length + 1, line.length + 3 + 8)
  await input.press('ArrowUp')
  await expectSelection(input, line.length + 1)
  await input.press('ArrowUp')
  await expectSelection(input, 8)
})

test('continues down across a shared offset between references on different visual lines', async ({
  input,
  load,
  page
}) => {
  await page.addStyleTag({
    content: `
      [data-tfm-editor] { font-family: monospace; width: 26ch; }
      [data-tfm-editor] .reference-token { display: inline-block; white-space: nowrap; }
    `
  })
  await load({ text: `${firstReference}${firstReference}\nend` })
  await selectOffset(input, 0)

  for (const offset of [1, 3]) {
    await input.press('ArrowDown')
    await expectSelection(input, offset)
  }

  await input.press('ArrowUp')
  await expectSelection(input, 1)
  await input.press('x')
  await expect(page.getByTestId('source')).toHaveJSProperty(
    'textContent',
    `${firstReference}x${firstReference}\nend`
  )
})
