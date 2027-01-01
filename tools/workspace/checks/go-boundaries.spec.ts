import { expect, test } from 'bun:test'

import { publishedGoModule } from '../go-workspace.ts'
import { validateGoImports } from './go-boundaries.ts'

const root = publishedGoModule.path
const sdk = root + '/packages/sdk/go'
const core = root + '/packages/core/go/ast'

test('the Go facade can compose packages but cannot be imported by them', () => {
  const imports = [`${root} ${sdk}`, `${sdk} ${core} io ${root}-other`, core]
  expect(validateGoImports(imports.join('\r\n')).order).toEqual([core, sdk])
  expect(() => validateGoImports(`${sdk} ${root}`)).toThrow(
    'Unknown package dependency'
  )
})

test('unowned Go packages cannot enter through the facade or production imports', () => {
  const unknown = root + '/packages/core/gopher'
  expect(() => validateGoImports(unknown)).toThrow('Unknown Go package')
  expect(() => validateGoImports(`${root} ${unknown}`)).toThrow(
    'Unknown Go package'
  )

  expect(() => validateGoImports(`${sdk} ${unknown}`)).toThrow(
    'Unknown package dependency'
  )
})
