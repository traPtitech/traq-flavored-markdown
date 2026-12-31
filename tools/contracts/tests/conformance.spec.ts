import { copyFile } from 'node:fs/promises'
import path from 'node:path'

import { write } from 'bun'
import { expect, test } from 'bun:test'

import { encodeJson } from '../../../packages/core/typescript/src/validation.ts'
import cases from '../../../tests/fixtures/contract-bindings.json' with { type: 'json' }
import { jsonObject, parseJson } from '../../infrastructure/json.ts'
import { withTempDirectory } from '../../workspace/infrastructure/temp-directory.ts'
import { repositoryRoot } from '../../workspace/paths.ts'
import { goContracts } from '../emitters/go/declarations.ts'
import { typescriptContracts } from '../emitters/typescript/declarations.ts'
import { runCommand } from '../io/io.ts'
import { fieldPresence } from '../model/ir.ts'
import { contractModule } from '../model/module.ts'
import { settings } from './conformance.ts'
import { writeModule } from './go-module.ts'
import { loadValidator, typeErrors } from './validator.ts'

test('TypeScript accepts the shared inputs and expanded defaults at compile time', async () => {
  const valid = cases.flatMap(({ input, expected }) =>
    expected === null ? [] : [input, expected]
  )
  const source = typescriptContracts(contractModule([settings]))
  const assignments = 'const examples: Settings[] = ' + JSON.stringify(valid)

  expect(await typeErrors(source + '\n' + assignments)).toEqual([])
})

test('TypeScript validates the shared wire cases and preserves omitted fields', async () => {
  const validate = await loadValidator(settings)
  if (settings.shape.kind !== 'object') {
    throw new Error('Expected settings record')
  }

  const defaults = Object.fromEntries(
    settings.shape.fields.flatMap(field => {
      const presence = fieldPresence(field)
      return presence.kind === 'defaulted' ? [[field.name, presence.value]] : []
    })
  )

  for (const { name, input, expected } of cases) {
    expect(validate(input), name).toBe(expected !== null)
    if (expected === null) continue

    const wire = encodeJson(input, { bytes: 4096, depth: 16, values: 128 })
    const decoded = jsonObject(parseJson(wire, name), name)
    expect(decoded, name).toEqual(input)

    // TypeScript retains omission on the wire. Apply the contract defaults only for comparison.
    expect({ ...defaults, ...decoded }, name).toEqual(expected)
    expect(validate(expected), name).toBe(true)
  }
})

test('Go decodes and re-encodes the shared wire cases', async () => {
  await withTempDirectory('go-conformance-', async directory => {
    await writeModule(directory)

    await write(
      path.join(directory, 'settings.go'),
      goContracts('example', contractModule([settings]))
    )

    await copyFile(
      path.join(repositoryRoot, 'tests/fixtures/contract-bindings.json'),
      path.join(directory, 'cases.json')
    )

    await copyFile(
      path.join(import.meta.dir, 'testdata/conformance_test.go'),
      path.join(directory, 'conformance_test.go')
    )

    await runCommand(['go', 'test', './...'], directory)
  })
}, 60_000)
