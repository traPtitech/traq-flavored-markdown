import type { DocumentSchema, NodeVariant } from '@traq-flavored-markdown/core'

import type { AstOutput, Output, SyntaxDocument } from './api.js'
import { type Step, defineOutput, stepOf } from './output-step.js'

export function createAst<V extends NodeVariant>(
  schema: DocumentSchema<V>
): AstOutput<V> {
  const syntax = defineOutput<SyntaxDocument<V>, object>(
    { kind: 'ast', schema, syntax: true },
    {}
  )

  return defineOutput(
    { kind: 'ast', schema, syntax: false },
    {
      withSyntax: () => syntax
    }
  )
}

type Combined<O> = string extends keyof O
  ? Record<string, unknown>
  : { [K in keyof O]: O[K] extends Output<infer T> ? T : never }

export function combine<O extends Record<string, Output<unknown>>>(
  outputs: O & Record<Extract<keyof O, symbol>, never>
): Output<Combined<O>> {
  const entries: [string, Step][] = []

  for (const key of Reflect.ownKeys(outputs)) {
    if (
      typeof key !== 'string' ||
      !Object.prototype.propertyIsEnumerable.call(outputs, key)
    ) {
      throw new TypeError('Expected enumerable string output names')
    }

    entries.push([key, stepOf(outputs[key]!)])
  }

  if (!entries.length) throw new TypeError('Expected at least one output')
  return defineOutput({ kind: 'combine', entries }, {})
}
