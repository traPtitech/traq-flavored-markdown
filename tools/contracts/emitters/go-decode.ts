import { type ContractField, type ContractShape } from '../model/ir.ts'
import { quoted as q } from '../model/schema.ts'
import { fieldName } from './go-names.ts'
import {
  type GoContext,
  checked,
  goFunction,
  goType,
  inlineFunction,
  optional,
  useImports
} from './go-types.ts'
import { type Source, block, lines, sections } from './source.ts'

const decoderFunction = (type: string, ...body: Source[]) =>
  goFunction(`func(raw json.RawMessage, value *${type}) error`, body)

/** A decoder builds each value once; named references invoke their own decoder. */
export function decoder(shape: ContractShape, context: GoContext): string {
  const type = goType(shape, context)
  useImports(context, 'contract')

  switch (shape.kind) {
    case 'string': {
      if (shape.minLength === undefined && shape.maxLength === undefined) {
        return 'contract.Decode[string]'
      }

      useImports(context, 'json', 'fmt', 'utf8')

      const bounds: string[] = []

      if (shape.minLength !== undefined) {
        bounds.push(
          `if length < ${shape.minLength} { return fmt.Errorf("string shorter than schema bound") }`
        )
      }

      if (shape.maxLength !== undefined) {
        bounds.push(
          `if length > ${shape.maxLength} { return fmt.Errorf("string longer than schema bound") }`
        )
      }

      return decoderFunction(
        'string',
        checked('contract.Decode(raw, value)'),
        lines('length := uint64(utf8.RuneCountInString(*value))', bounds[0]),
        bounds.slice(1),
        'return nil'
      )
    }

    case 'integer':
    case 'number':
      useImports(context, 'json', 'fmt')

      return decoderFunction(
        type,
        checked('contract.Decode(raw, value)'),
        `if *value < ${shape.min} || *value > ${shape.max} { return fmt.Errorf("number outside schema range") }`,
        'return nil'
      )

    case 'nullable':
      useImports(context, 'json')

      return inlineFunction(
        `func(raw json.RawMessage, value *${type}) error`,
        `contract.Nullable(raw, value, ${decoder(shape.inner, context)})`
      )

    case 'array':
      useImports(context, 'json')

      if (shape.minItems !== undefined || shape.maxItems !== undefined) {
        useImports(context, 'fmt')
      }

      return decoderFunction(
        type,
        checked(`contract.Array(raw, value, ${decoder(shape.items, context)})`),
        shape.minItems !== undefined &&
          `if len(*value) < ${shape.minItems} { return fmt.Errorf("array shorter than schema bound") }`,
        shape.maxItems !== undefined &&
          `if len(*value) > ${shape.maxItems} { return fmt.Errorf("array longer than schema bound") }`,
        'return nil'
      )

    case 'enum':
    case 'literal': {
      useImports(context, 'json')
      const choices = shape.kind === 'literal' ? [shape.value] : shape.values

      return decoderFunction(
        'string',
        checked('contract.Decode(raw, value)'),
        `return contract.Enum(*value, ${choices.map(value => q(value)).join(', ')})`
      )
    }

    case 'object':
      useImports(context, 'json')

      return decoderFunction(
        type,
        lines(
          'object, err := contract.Object(raw)',
          'if err != nil { return err }'
        ),
        decodeFields(shape.fields, context, '*value', true),
        'return nil'
      )

    default:
      return `contract.Decode[${type}]`
  }
}

export function decodeFields(
  value: readonly ContractField[],
  context: GoContext,
  destination: string,
  parenthesize = false,
  extraAllowed: string[] = []
) {
  useImports(context, 'contract')
  if (value.length > 0) useImports(context, 'fmt')

  const target = parenthesize ? `(${destination})` : destination

  const allowed = [...extraAllowed, ...value.map(field => field.name)].map(
    name => q(name)
  )

  return sections(
    checked(
      `contract.Fields(object${allowed.length ? ', ' + allowed.join(', ') : ''})`
    ),
    value.map(field => {
      const member = `${target}.${fieldName(field.name)}`

      const decodeValue = (destination: string) =>
        checked(
          `(${decoder(field.shape, context)})(raw, &${destination})`,
          `return fmt.Errorf("field %q: %w", ${q(field.name)}, err)`
        )

      const decode =
        !optional(field) ||
        (field.shape.kind === 'nullable' && context.collapseNullable)
          ? decodeValue(member)
          : field.shape.kind === 'nullable'
            ? sections(
                decodeValue(member + '.Value'),
                member + '.Present = true'
              )
            : sections(
                lines(
                  `var present ${goType(field.shape, context)}`,
                  decodeValue('present')
                ),
                `${member} = &present`
              )

      const missing = field.required
        ? `return fmt.Errorf("missing required field %q", ${q(field.name)})`
        : Object.hasOwn(field, 'default')
          ? checked(
              `(${decoder(field.shape, context)})(json.RawMessage(${q(JSON.stringify(field.default))}), &${member})`
            )
          : ''

      return block(
        `if raw, present := object[${q(field.name)}]; present {`,
        decode,
        missing ? block('} else {', missing) : '}'
      )
    })
  )
}
