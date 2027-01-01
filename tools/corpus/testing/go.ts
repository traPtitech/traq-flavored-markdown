import { deepStrictEqual, match, strictEqual } from 'node:assert'
import { copyFile, mkdir } from 'node:fs/promises'
import path from 'node:path'

import { runProcess } from '../../workspace/infrastructure/process.ts'
import { withTempDirectory } from '../../workspace/infrastructure/temp-directory.ts'
import { corpusRoot, runtimeTraqRoot, sdkRoot } from '../../workspace/paths.ts'
import { runFrontend } from '../comparison/frontend-worker.ts'
import { createRun, executeRun } from '../comparison/run.ts'
import { sha256 } from '../infrastructure/files.ts'
import {
  applicationGoModule,
  withPlainTextWorker
} from '../infrastructure/go-module.ts'
import { parseDifferenceLine, readLines } from '../infrastructure/jsonl.ts'
import type { DifferenceRow } from '../protocol/comparison.ts'
import { generateProtocol } from '../protocol/generate.ts'
import { buildReport } from '../report/build.ts'
import { fixturePlan } from './fixtures.ts'

await generateProtocol(true)
const env = { ...process.env, GOWORK: 'off' }

await runProcess(
  'go',
  ['test', '-count=1', './...'],
  path.join(corpusRoot, 'comparison/go'),
  { env }
)

// Compile and execute the real SDK adapters with local, deterministic legacy shims.
const fixtures = path.join(corpusRoot, 'testing/testdata')

async function createBaseline(baseline: string) {
  const goRoot = path.join(baseline, 'plain-text')
  await mkdir(path.join(goRoot, 'go-before'), { recursive: true })

  await copyFile(
    path.join(corpusRoot, 'comparison/go-app/main.go'),
    path.join(goRoot, 'main.go')
  )

  await Bun.write(path.join(goRoot, 'go.mod'), await applicationGoModule())
  await copyFile(
    path.join(fixtures, 'parser.go'),
    path.join(goRoot, 'go-before/parser.go')
  )

  const packageDirectory = path.join(
    baseline,
    'node_modules/@traptitech/traq-markdown-it'
  )

  await mkdir(packageDirectory, { recursive: true })

  await Bun.write(
    path.join(packageDirectory, 'package.json'),
    '{"name":"@traptitech/traq-markdown-it","type":"module","exports":"./index.js"}'
  )

  await copyFile(
    path.join(fixtures, 'renderer.js'),
    path.join(packageDirectory, 'index.js')
  )

  await runProcess('go', ['mod', 'tidy'], goRoot, { env })

  return goRoot
}

await withTempDirectory('corpus-integration-', async directory => {
  const baseline = path.join(directory, 'baseline')
  const goRoot = await createBaseline(baseline)

  const corpus = path.join(directory, 'input.jsonl')
  const mathSource = '$x^2$'
  const codeSource = '```js\nconst answer = 42\n```'
  const sources = ['plain', '**bold**', ':stamp:', mathSource, codeSource]

  await Bun.write(
    corpus,
    sources.map(source => JSON.stringify({ source })).join('\n') + '\n'
  )

  const plan = await createRun(
    fixturePlan({
      corpus,
      corpusSha256: await sha256(corpus),
      output: path.join(directory, 'run'),
      baselineDirectory: baseline,
      candidateDirectory: path.join(sdkRoot, 'dist'),
      wasm: path.join(runtimeTraqRoot, 'dist/parser.wasm')
    })
  )

  await withPlainTextWorker(baseline, async worker => {
    if (!worker) throw new Error('Missing plain-text worker')
    await executeRun(plan, {
      frontend: async current => {
        await runFrontend(current)
      },

      plainText: () =>
        runProcess(
          worker,
          ['-plan', path.join(plan.output, 'run.json')],
          goRoot,
          { env }
        )
    })
  })

  const report = await buildReport(
    plan.output,
    '<script type="application/json" id="metadata"></script><script type="application/json" id="payload"></script>'
  )
  strictEqual(report.metadata.messages, sources.length)

  for (const profile of ['render', 'inline', 'plainText'] as const) {
    const result = report.metadata.results[profile]
    strictEqual(result?.messages, sources.length, profile + ' message count')
    strictEqual(result?.beforeErrors, 0, profile + ' baseline errors')
    strictEqual(result?.afterErrors, 0, profile + ' candidate errors')
  }

  const differences: DifferenceRow[] = []

  for (const file of [
    'frontend-differences.jsonl',
    'plain-text-differences.jsonl'
  ]) {
    for await (const line of readLines(path.join(plan.output, file))) {
      differences.push(parseDifferenceLine(line))
    }
  }

  for (const profile of ['render', 'inline', 'plainText'] as const) {
    const row = differences.find(
      item => item.profile === profile && item.source === '**bold**'
    )
    if (!row) throw new Error(profile + ': missing strong emphasis difference')
    const kind = profile === 'plainText' ? 'text' : 'html'
    deepStrictEqual(
      row.before,
      { kind, value: '**bold**' },
      profile + ' baseline'
    )

    if (profile === 'plainText') {
      deepStrictEqual(row.after, { kind, value: 'bold' })
    } else {
      strictEqual(row.after.kind, 'html')
      match(row.after.value, /<strong>bold<\/strong>/)
    }
  }

  for (const [source, marker] of [
    [mathSource, 'class="katex"'],
    [codeSource, 'class="hljs-keyword"']
  ] as const) {
    const candidate = differences.find(
      row => row.profile === 'render' && row.source === source
    )?.after
    if (candidate?.kind !== 'html' || !candidate.value.includes(marker)) {
      throw new Error(
        `Synthetic SDK integration omitted the default adapter output: ${marker}`
      )
    }
  }

  process.stdout.write(
    'PASS Go protocol, both SDK adapters, complete run manifest, and report assembly\n'
  )
})
