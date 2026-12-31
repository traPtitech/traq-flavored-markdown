import { expect, test } from 'bun:test'

import { readNpmPack } from './npm-pack.ts'

const name = '@traq-flavored-markdown/core'

const packed = {
  name,
  version: '0.1.7',
  filename: 'traq-flavored-markdown-core-0.1.7.tgz',
  integrity: 'sha512-core',
  files: [{ path: 'dist/index.js' }]
}

const other = {
  ...packed,
  name: 'other',
  filename: 'other.tgz',
  integrity: 'sha512-other'
}

for (const [version, output] of [
  [11, [other, packed]],
  [12, { other, [name]: packed }]
] as const) {
  test(`selects the requested archive and integrity from npm ${version}`, () => {
    expect(readNpmPack(JSON.stringify(output), name)).toEqual(packed)
  })
}

test('rejects a missing or invalid integrity before comparing archives', () => {
  for (const integrity of [undefined, null, 42, '', '  ']) {
    const invalid = { ...packed, integrity }

    for (const output of [[invalid], { [name]: invalid }]) {
      expect(() => readNpmPack(JSON.stringify(output), name)).toThrow(
        /missing integrity/
      )
    }
  }
})

test('rejects missing packages and incomplete pack metadata', () => {
  for (const output of [
    [],
    {},
    null,
    [other],
    { other },
    { [name]: { ...packed, name: 'other' } },
    { [name]: { ...packed, version: null } },
    { [name]: { ...packed, filename: null } },
    { [name]: { ...packed, files: [{}] } }
  ]) {
    expect(() => readNpmPack(JSON.stringify(output), name)).toThrow(
      'npm pack did not return a valid package'
    )
  }
})
