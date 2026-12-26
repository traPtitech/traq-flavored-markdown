import path from 'node:path'

import { pathToFileURL, write } from 'bun'
import { expect, test } from 'bun:test'
import ts from 'typescript'

import { withTempDirectory } from '../../workspace/infrastructure/temp-directory.ts'
import { packageRoot } from '../../workspace/paths.ts'
import { emitTypeScriptValidators } from '../emitters/typescript-validators.ts'
import { contractModule } from '../model/ir.ts'
import { parseSchema } from '../model/read-schema.ts'
import { expandSchema } from '../model/schema.ts'
import { object, schema } from './fixtures.ts'

test('resolved string contracts preserve bounds and reject malformed constraints', () => {
  const bounded = { kind: 'string', minLength: 2, maxLength: 2 } as const
  const label = schema('Label', object({ value: bounded }))
  const module = contractModule([parseSchema(label, 'label')])

  expect(module.definitions.get('Label')?.shape).toMatchObject({
    kind: 'object',
    fields: [{ shape: { kind: 'string', minLength: 2, maxLength: 2 } }]
  })

  const nullable = schema('NullableLabel', { kind: 'nullable', inner: bounded })
  expect(expandSchema(parseSchema(nullable, 'nullableLabel'))).toMatchObject({
    kind: 'nullable',
    inner: { kind: 'string', minLength: 2, maxLength: 2 }
  })

  const text = schema('Text', bounded)
  const parse = (shape: unknown) => parseSchema({ ...text, shape }, 'text')

  for (const bound of [-1, 0.5, Infinity, Number.MAX_SAFE_INTEGER + 1, '2']) {
    expect(() => parse({ kind: 'string', minLength: bound })).toThrow()
    expect(() => parse({ kind: 'string', maxLength: bound })).toThrow()
  }

  expect(() => parse({ ...bounded, minLength: 3 })).toThrow()
  expect(() => parse({ ...bounded, pattern: '[a-z]+' })).toThrow()
})

test('generated string validators count Unicode scalars rather than bytes, UTF-16 units or graphemes', async () => {
  const text = schema(
    'Text',
    object({
      value: { kind: 'string', minLength: 2, maxLength: 2 },
      lower: { kind: 'string', minLength: 2 },
      upper: { kind: 'string', maxLength: 2 },
      empty: { kind: 'string', maxLength: 0 }
    })
  )

  const generated = emitTypeScriptValidators(
    [['example::Text', text]],
    pathToFileURL(
      path.join(packageRoot('core'), 'typescript', 'src', 'validation.ts')
    ).href,
    pathToFileURL(path.join(packageRoot('core'), 'typescript', 'src', 'ast.ts'))
      .href
  )

  const compiled = ts.transpileModule(generated, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext
    }
  }).outputText

  await withTempDirectory('traq-string-', async directory => {
    const filename = path.join(directory, 'text.mjs')
    await write(filename, compiled)
    const { definitions } = await import(pathToFileURL(filename).href)
    const validate = definitions.Text.validateData
    const fields = { lower: '日😀字', upper: '', empty: '' }

    for (const value of ['ab', '日😀', 'e\u0301']) {
      expect(validate({ ...fields, value })).toBe(true)
    }

    for (const value of [
      '',
      '日',
      '😀',
      'abc',
      '日😀字',
      '\ud800x',
      'x\udc00',
      null,
      2
    ]) {
      expect(validate({ ...fields, value })).toBe(false)
    }

    expect(validate({ ...fields, value: '日😀', lower: '😀' })).toBe(false)
    expect(validate({ ...fields, value: '日😀', upper: '日😀字' })).toBe(false)
    expect(validate({ ...fields, value: '日😀', empty: '😀' })).toBe(false)
  })
})
