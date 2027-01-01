import { type Source, block, lines, quoted, sections } from '../source.ts'
import {
  type GoImport,
  checked,
  goFunction,
  goType,
  inlineFunction
} from './source.ts'
import type { GoField, GoType } from './types.ts'

const decoderFunction = (type: string, ...body: Source[]) =>
  goFunction(`func(raw contract.Value, value *${type}) error`, body)

/** A decoder builds each value once; named references invoke their own decoder. */
export function decoder(shape: GoType, imports: Set<GoImport>): string {
  const type = goType(shape)
  imports.add('contract')

  switch (shape.kind) {
    case 'string': {
      if (shape.minLength === undefined && shape.maxLength === undefined) {
        return 'contract.Decode[string]'
      }

      imports.add('fmt')
      imports.add('utf8')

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
      imports.add('fmt')

      return decoderFunction(
        type,
        checked('contract.Decode(raw, value)'),
        `if *value < ${shape.min} || *value > ${shape.max} { return fmt.Errorf("number outside schema range") }`,
        'return nil'
      )

    case 'nullable':
      return inlineFunction(
        `func(raw contract.Value, value *${type}) error`,
        `contract.Nullable(raw, value, ${decoder(shape.inner, imports)})`
      )

    case 'array':
      if (shape.minItems !== undefined || shape.maxItems !== undefined) {
        imports.add('fmt')
      }

      return decoderFunction(
        type,
        checked(`contract.Array(raw, value, ${decoder(shape.items, imports)})`),
        shape.minItems !== undefined &&
          `if len(*value) < ${shape.minItems} { return fmt.Errorf("array shorter than schema bound") }`,
        shape.maxItems !== undefined &&
          `if len(*value) > ${shape.maxItems} { return fmt.Errorf("array longer than schema bound") }`,
        'return nil'
      )

    case 'enum':
    case 'literal': {
      const choices = shape.kind === 'literal' ? [shape.value] : shape.values

      return decoderFunction(
        'string',
        checked('contract.Decode(raw, value)'),
        `return contract.Enum(*value, ${choices.map(value => quoted(value)).join(', ')})`
      )
    }

    case 'object':
      return decoderFunction(
        type,
        lines(
          'object, err := contract.Object(raw)',
          'if err != nil { return err }'
        ),
        decodeFields(shape.fields, imports, '*value', true),
        'return nil'
      )

    default:
      return `contract.Decode[${type}]`
  }
}

export function decodeFields(
  value: readonly GoField[],
  imports: Set<GoImport>,
  destination: string,
  parenthesize = false,
  extraAllowed: string[] = []
) {
  imports.add('contract')
  if (value.length > 0) imports.add('fmt')

  const target = parenthesize ? `(${destination})` : destination

  const allowed = [...extraAllowed, ...value.map(field => field.key)].map(
    name => quoted(name)
  )

  return sections(
    checked(
      `contract.Fields(object${allowed.length ? ', ' + allowed.join(', ') : ''})`
    ),
    value.map(field => {
      const member = `${target}.${field.name}`

      const decodeField = decoder(field.value, imports)
      const decodeValue = (destination: string) =>
        checked(
          `(${decodeField})(raw, &${destination})`,
          `return fmt.Errorf("field %q: %w", ${quoted(field.key)}, err)`
        )

      const { storage, presence } = field
      const decode =
        storage === 'direct'
          ? decodeValue(member)
          : storage === 'nullable'
            ? sections(
                decodeValue(member + '.Value'),
                member + '.Present = true'
              )
            : sections(
                lines(
                  `var present ${goType(field.value)}`,
                  decodeValue('present')
                ),
                `${member} = &present`
              )

      const missing =
        presence.kind === 'required'
          ? `return fmt.Errorf("missing required field %q", ${quoted(field.key)})`
          : presence.kind === 'defaulted'
            ? checked(
                `(${decodeField})(contract.JSON([]byte(${quoted(JSON.stringify(presence.value))})), &${member})`
              )
            : ''

      return block(
        `if raw, present := object.Lookup(${quoted(field.key)}); present {`,
        decode,
        missing ? block('} else {', missing) : '}'
      )
    })
  )
}
