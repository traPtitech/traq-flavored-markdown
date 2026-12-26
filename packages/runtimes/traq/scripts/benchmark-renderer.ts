import { getHeapStatistics } from 'node:v8'

import { ast, createRuntime, v1 } from '@traq-flavored-markdown/traq/node'
import { definitions } from '@traq-flavored-markdown/traq/nodes'
import { createHtmlRenderer } from '@traq-flavored-markdown/traq/renderer'

function median(values: number[]) {
  return values.sort((a, b) => a - b)[Math.floor(values.length / 2)]!
}

function measure(label: string, iterations: number, run: () => number) {
  const times: number[] = []
  const allocations: number[] = []
  let checksum = 0

  for (let trial = 0; trial < 10; trial++) {
    const before = getHeapStatistics().total_allocated_bytes
    const start = performance.now()

    for (let i = 0; i < iterations; i++) checksum += run()

    const duration = performance.now() - start
    const allocated = getHeapStatistics().total_allocated_bytes - before

    if (trial >= 3) {
      times.push(duration / iterations)
      allocations.push(allocated / iterations)
    }
  }

  console.log(
    label,
    median(times).toFixed(3),
    'ms',
    Math.round(median(allocations)),
    'bytes',
    checksum
  )
}

using runtime = await createRuntime()
using grammar = runtime.compile(v1)
using parser = grammar.withOutput(ast)
const renderer = createHtmlRenderer()

for (const [name, source] of [
  ['wide', '**abc** '.repeat(400)],
  ['deep', '> '.repeat(48) + '**abc** '.repeat(100)]
] as const) {
  const doc = parser.parse(source)
  const nodes = [...doc.walk()]

  console.log(name, nodes.length, 'nodes')

  measure('schema', 300, () => {
    let count = 0

    for (const node of nodes) {
      if (doc.matches(node, definitions.Strong)) count++
    }

    return count
  })

  measure('render', 20, () => renderer.render(doc).length)
}
