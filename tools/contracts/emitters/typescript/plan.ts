import type { ContractShape } from '../../model/ir.ts'
import type { ContractModule } from '../../model/module.ts'
import type { Shape } from '../../model/schema.ts'
import { block, lines, quoted, sections } from '../source.ts'
import { propertyKey } from './names.ts'

type Expression = { type: string; check: string }

function nonNullable(shape: Shape) {
  while (shape.kind === 'nullable') shape = shape.inner
  return shape
}

function editorMetadata(shape: Shape) {
  const value = nonNullable(shape)
  const arrayFields = []

  if (value.kind === 'object') {
    for (const field of value.fields) {
      const type = nonNullable(field.shape)
      if (type.kind !== 'array') continue

      const { minItems, maxItems } = type
      if (minItems !== undefined || maxItems !== undefined) {
        arrayFields.push({ name: field.name, bounds: { minItems, maxItems } })
      }
    }
  }

  return {
    values: value.kind === 'enum' ? value.values : undefined,
    arrayFields
  }
}

function description(text?: string): string {
  if (!text) return ''

  return block(
    '/**',
    lines(
      text
        .replaceAll('*/', '* /')
        .split('\n')
        .map(line => ` * ${line}`)
    ),
    ' */'
  )
}

function stringCheck(shape: Extract<ContractShape, { kind: 'string' }>) {
  if (shape.minLength === undefined && shape.maxLength === undefined) {
    return 'string'
  }

  const bounds = [
    ...(shape.minLength !== undefined ? [`length >= ${shape.minLength}`] : []),
    ...(shape.maxLength !== undefined ? [`length <= ${shape.maxLength}`] : [])
  ]

  return block(
    '(value: unknown) => {',
    sections(
      'if (!string(value)) return false;',
      'let length = 0;',
      block(
        'for (const scalar of value) {',
        sections(
          lines(
            'const point = scalar.codePointAt(0)!;',
            'if (point >= 0xd800 && point <= 0xdfff) return false;'
          ),
          'length++;'
        )
      ),
      `return ${bounds.join(' && ')};`
    )
  )
}

export function planTypeScript(module: ContractModule) {
  const builtin = (name: string) =>
    module.definitions.has(name) ? 'globalThis.' + name : name
  const expressions = new Map<string, Expression>()

  function lookup(name: string) {
    const value = expressions.get(name)
    if (!value) throw new Error('Unknown TypeScript declaration: ' + name)
    return value
  }

  function expression(shape: ContractShape): Expression {
    switch (shape.kind) {
      case 'reference':
        return {
          type: shape.name,
          check: 'validate' + shape.name
        }

      case 'string':
        return { type: 'string', check: stringCheck(shape) }

      case 'boolean':
        return { type: 'boolean', check: 'boolean' }

      case 'integer':
      case 'number': {
        const test =
          shape.kind === 'integer' ? 'Number.isInteger' : 'Number.isFinite'
        return {
          type: 'number',
          check: `(value: unknown) => typeof value === "number" && ${test}(value) && value >= ${shape.min} && value <= ${shape.max}`
        }
      }

      case 'literal':
        return {
          type: quoted(shape.value),
          check: `oneOf(${quoted(shape.value)})`
        }

      case 'enum': {
        const values = shape.values.map(value => quoted(value))
        return {
          type: values.join(' | '),
          check: `oneOf(${values.join(',')})`
        }
      }

      case 'union': {
        const variants = module
          .variants(shape)
          .map(({ tag, shape }) => ({ tag, ...expression(shape) }))

        const checks = variants.map(
          ({ tag, check }) => `[${quoted(tag)},${check}]`
        )
        return {
          type: variants.map(branch => branch.type).join(' | '),
          check: `taggedUnion(${quoted(shape.discriminator)},[${checks.join(',')}])`
        }
      }

      case 'nullable': {
        const inner = expression(shape.inner)
        return {
          type: inner.type + ' | null',
          check: `nullable(${inner.check})`
        }
      }

      case 'array': {
        const item = expression(shape.items)
        const { minItems, maxItems } = shape
        const bounded = minItems !== undefined || maxItems !== undefined
        const args = [item.check]
        if (bounded) {
          args.push(String(minItems ?? 0))
        }

        if (maxItems !== undefined) args.push(String(maxItems))

        return {
          type: `${builtin('Array')}<${item.type}>`,
          check: `arrayOf(${args.join(', ')})`
        }
      }

      case 'object': {
        const properties: string[] = []
        const required: string[] = []
        const optional: string[] = []

        for (const field of shape.fields) {
          const { name } = field
          const requiredField = module.field(field).presence.kind === 'required'
          const value = expression(field.shape)
          properties.push(
            lines(
              description(field.description),
              `${quoted(name)}${requiredField ? '' : '?'}: ${value.type};`
            )
          )
          const checks = requiredField ? required : optional
          checks.push(`${propertyKey(name)}:${value.check}`)
        }

        const args = [required]
        if (optional.length) args.push(optional)

        return {
          type: properties.length
            ? block('{', lines(properties))
            : `${builtin('Record')}<string, never>`,
          check:
            'recordOf(' +
            args.map(group => '{' + group.join(',') + '}').join(',') +
            ')'
        }
      }
    }
  }

  // Validators must precede their callers. Public declarations retain contract order.
  for (const { name, shape } of module.dependencyOrder) {
    expressions.set(name, expression(shape))
  }

  const declarations = [...module.definitions.values()].map(definition => ({
    name: definition.name,
    doc: description(definition.description),
    ...lookup(definition.name),
    ...editorMetadata(module.expanded(definition.name))
  }))

  return { declarations, validators: expressions }
}

export type TypeScriptPlan = ReturnType<typeof planTypeScript>
