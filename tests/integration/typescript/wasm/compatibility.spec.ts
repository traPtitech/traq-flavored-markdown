import { ast, v1 } from '@traq-flavored-markdown/traq/node'
import { expect, test } from 'bun:test'

import commonmark from '../../../fixtures/commonmark-0.31.2.json' with { type: 'json' }
import extensions from '../../../fixtures/traq/traq-v1-extensions.json' with { type: 'json' }
import { createRuntime } from '../../../support/markdown-host.ts'
import { wasmBytes } from './artifact.ts'
import { snapshot } from './snapshot.ts'

type ExpectedTrees = Record<
  'block' | 'inline',
  { Ok: { source: string; children: unknown[] } }
>

test('traQ V1 matches the frozen block and inline trees for every original input', async () => {
  const trees: { example: number; expected: ExpectedTrees }[] = await Bun.file(
    new URL('../../../fixtures/traq/traq-v1-commonmark.json', import.meta.url)
  ).json()

  expect(commonmark).toHaveLength(652)
  expect(trees).toHaveLength(commonmark.length)
  expect(extensions).toHaveLength(21)

  using runtime = await createRuntime(wasmBytes)
  using grammar = runtime.compile(v1)
  using parser = grammar.withOutput(ast)

  function check(name: string, source: string, expected: ExpectedTrees) {
    expect(snapshot(parser.parse(source)), name + ' block').toEqual(
      expected.block.Ok
    )

    expect(snapshot(parser.parseInline(source)), name + ' inline').toEqual(
      expected.inline.Ok
    )
  }

  for (const [index, input] of commonmark.entries()) {
    const row = trees[index]!
    expect(input.example).toBe(index + 1)
    expect(row.example).toBe(input.example)

    check('CommonMark ' + input.example, input.markdown, row.expected)
  }

  for (const { name, source, expected } of extensions) {
    check(name, source, expected)
  }
})
