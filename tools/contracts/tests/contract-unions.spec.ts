import path from 'node:path'

import { pathToFileURL, write } from 'bun'
import { expect, test } from 'bun:test'
import ts from 'typescript'

import { withTempDirectory } from '../../workspace/infrastructure/temp-directory.ts'
import { packageRoot } from '../../workspace/paths.ts'
import { kotlinContracts } from '../emitters/kotlin.ts'
import { emitTypeScriptValidators } from '../emitters/typescript-validators.ts'
import { object, ref, schema, uint } from './fixtures.ts'

test('tagged Rust unions validate their discriminators and variant fields', async () => {
  const stamp = schema(
    'StampData',
    object({
      kind: ref('StampKind'),
      animations: {
        kind: 'array',
        items: { kind: 'enum', values: ['rotate', 'rotate-inv'] }
      }
    }),
    [
      {
        name: 'StampKind',
        shape: {
          kind: 'union',
          discriminator: 'type',
          variants: [
            ref('NormalStamp'),
            object({
              type: { kind: 'literal', value: 'hex_color' },
              name: { kind: 'string' },
              rgb: uint()
            })
          ]
        }
      },
      {
        name: 'NormalStamp',
        shape: object({ type: ref('NormalTag'), name: { kind: 'string' } })
      },
      { name: 'NormalTag', shape: { kind: 'literal', value: 'normal' } }
    ]
  )

  const source = emitTypeScriptValidators(
    [['example::StampData', stamp]],
    pathToFileURL(
      path.join(packageRoot('core'), 'typescript', 'src', 'validation.ts')
    ).href,
    pathToFileURL(path.join(packageRoot('core'), 'typescript', 'src', 'ast.ts'))
      .href
  )

  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext
    }
  }).outputText

  await withTempDirectory('traq-union-', async directory => {
    const module = `${directory}/union.mjs`
    await write(module, compiled)
    const { definitions } = await import(pathToFileURL(module).href)
    const validate = definitions.StampData.validateData

    expect(
      validate({ kind: { type: 'normal', name: 'x' }, animations: [] })
    ).toBe(true)

    expect(
      validate({
        kind: { type: 'hex_color', name: 'x', rgb: 0 },
        animations: ['rotate']
      })
    ).toBe(true)

    for (const kind of [
      { type: 'invalid', name: 'x' },
      { type: 'normal' },
      { type: 'normal', name: 'x', rgb: 0 },
      { type: 'hex_color', name: 'x', rgb: -1 }
    ]) {
      expect(validate({ kind, animations: [] })).toBe(false)
    }

    expect(
      validate({ kind: { type: 'normal', name: 'x' }, animations: ['bad'] })
    ).toBe(false)
  })
})

test('Kotlin sealed interfaces expose required fields common to every variant', () => {
  const source = kotlinContracts('sdk', [
    schema('Marker', {
      kind: 'union',
      discriminator: 'kind',
      variants: [
        object({
          kind: { kind: 'literal', value: 'open' },
          start: uint(),
          value: uint()
        }),
        object({
          kind: { kind: 'literal', value: 'prefix' },
          start: uint(),
          value: { kind: 'string' },
          columns: uint()
        })
      ]
    })
  ])

  expect(source).toContain('sealed interface Marker {\n    val start: Long')
  expect(source.match(/override val start: Long/g)).toHaveLength(2)
  expect(source).not.toContain('override val value')
  expect(source).not.toContain('override val columns')
})
