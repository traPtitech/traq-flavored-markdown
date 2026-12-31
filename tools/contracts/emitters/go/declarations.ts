import {
  type ContractDefinition,
  type ContractShape,
  type ResolvedSchema
} from '../../model/ir.ts'
import { type ContractModule, contractModule } from '../../model/module.ts'
import {
  type Source,
  block,
  lines,
  quoted,
  sections,
  sourceFile
} from '../source.ts'
import { decodeFields, decoder } from './decode.ts'
import { GoNames, enumName, fieldName } from './names.ts'
import {
  type GoContext,
  type GoFragment,
  type GoOptions,
  checked,
  declarationName,
  fields,
  goFile,
  goFunction,
  goType,
  typeName,
  useImports
} from './types.ts'

function contractDecoder(name: string, ...body: Source[]) {
  return sections(
    goFunction(
      `func (value *${name}) UnmarshalJSON(raw []byte) error`,
      'return value.DecodeContract(contract.JSON(raw))'
    ),
    goFunction(
      `func (value *${name}) DecodeContract(raw contract.Value) error`,
      ...body
    )
  )
}

function objectDeclaration(
  name: string,
  value: Extract<ContractShape, { kind: 'object' }>,
  context: GoContext
) {
  return sections(
    block(`type ${name} struct {`, fields(value.fields, context)),
    contractDecoder(
      name,
      lines(
        'object, err := contract.Object(raw)',
        'if err != nil { return err }'
      ),
      `var decoded ${name}`,
      decodeFields(value.fields, context, 'decoded'),
      lines('*value = decoded', 'return nil')
    )
  )
}

function enumDeclaration(name: string, values: string[], context: GoContext) {
  useImports(context, 'json', 'contract')

  const constants = values.map(value =>
    context.names.add(name + enumName(value))
  )

  const choices = values.map(value => quoted(value)).join(', ')

  return sections(
    `type ${name} string`,
    block(
      'const (',
      lines(
        values.map(
          (value, index) => `${constants[index]} ${name} = ${quoted(value)}`
        )
      ),
      ')'
    ),
    contractDecoder(
      name,
      lines('var decoded string', checked('contract.Decode(raw, &decoded)')),
      checked(`contract.Enum(decoded, ${choices})`),
      lines(`*value = ${name}(decoded)`, 'return nil')
    ),
    goFunction(
      `func (value ${name}) MarshalJSON() ([]byte, error)`,
      checked(`contract.Enum(string(value), ${choices})`, 'return nil, err'),
      'return json.Marshal(string(value))'
    )
  )
}

function unionDeclaration(
  name: string,
  shape: Extract<ContractShape, { kind: 'union' }>,
  context: GoContext
) {
  useImports(context, 'json', 'fmt', 'contract')

  const discriminator = shape.discriminator
  const tagField = fieldName(discriminator)

  const variants = context.module.variants(shape).map(variant => ({
    ...variant,
    member: enumName(variant.tag)
  }))

  const members = new GoNames(name)
  members.add('DecodeContract')

  for (const variant of variants) {
    members.add(variant.member)
    context.names.add(name + variant.member)
  }

  const unmarshal = contractDecoder(
    name,
    lines(
      'object, err := contract.Object(raw)',
      'if err != nil { return err }'
    ),
    lines(
      'var tag string',
      `tagValue, _ := object.Lookup(${quoted(discriminator)})`,
      checked('contract.Decode(tagValue, &tag)')
    ),
    block(
      'switch tag {',
      sections(
        variants.map(variant =>
          lines(
            `case ${quoted(variant.tag)}:`,
            sections(
              `var decoded ${name}${variant.member}`,
              decodeFields(variant.fields, context, 'decoded', false, [
                discriminator
              ]),
              lines(
                `*value = ${name}{${variant.member}: &decoded}`,
                'return nil'
              )
            )
          )
        )
      )
    ),
    'return fmt.Errorf("unknown union tag %q", tag)'
  )

  const marshal = goFunction(
    `func (value ${name}) MarshalJSON() ([]byte, error)`,
    'count := 0',
    variants.map(variant => `if value.${variant.member} != nil { count++ }`),
    'if count != 1 { return nil, fmt.Errorf("union requires exactly one variant") }',
    lines('var raw []byte', 'var err error'),
    variants.map(variant => {
      const tagged = `struct { ${tagField} string \`json:"${discriminator}"\`; *${name}${variant.member} }{${tagField}: ${quoted(variant.tag)}, ${name}${variant.member}: value.${variant.member}}`

      return `if value.${variant.member} != nil { raw, err = json.Marshal(${tagged}) }`
    }),
    'if err != nil { return nil, err }',
    lines(
      `var checked ${name}`,
      checked('json.Unmarshal(raw, &checked)', 'return nil, err')
    ),
    'return raw, nil'
  )

  return sections(
    block(
      `type ${name} struct {`,
      lines(
        variants.map(variant => `${variant.member} *${name}${variant.member}`)
      )
    ),
    variants.map(variant =>
      block(
        `type ${name}${variant.member} struct {`,
        fields(variant.fields, context)
      )
    ),
    unmarshal,
    marshal
  )
}

function emitGoDefinition(definition: ContractDefinition, context: GoContext) {
  const name = declarationName(definition.name, context)
  const description = definition.description?.trim().replace(/\s+/g, ' ')
  const doc = `// ${name} ${description ?? 'represents the ' + definition.name + ' contract.'}`
  return lines(doc, emitGoType(name, definition.shape, context))
}

function emitGoType(name: string, value: ContractShape, context: GoContext) {
  if (value.kind === 'reference') {
    return `type ${name} = ${goType(value, context)}`
  }

  if (value.kind === 'object') {
    const names = new GoNames(name)
    names.add('UnmarshalJSON')
    names.add('DecodeContract')
    for (const field of value.fields) names.add(fieldName(field.name))
  }

  if (value.kind === 'enum') return enumDeclaration(name, value.values, context)

  if (value.kind === 'union') return unionDeclaration(name, value, context)

  if (value.kind === 'object') {
    return objectDeclaration(name, value, context)
  }

  if (
    ['string', 'boolean', 'integer', 'number', 'literal'].includes(value.kind)
  ) {
    const type = goType(value, context)
    useImports(context, 'json')
    if (type === 'string') useImports(context, 'fmt', 'utf8')

    return sections(
      `type ${name} ${type}`,
      contractDecoder(
        name,
        lines(
          `var decoded ${type}`,
          checked(`(${decoder(value, context)})(raw, &decoded)`)
        ),
        lines(`*value = ${name}(decoded)`, 'return nil')
      ),
      goFunction(
        `func (value ${name}) MarshalJSON() ([]byte, error)`,
        type === 'string' &&
          'if !utf8.ValidString(string(value)) { return nil, fmt.Errorf("invalid UTF-8") }',
        lines(
          `raw, err := json.Marshal(${type}(value))`,
          'if err != nil { return nil, err }'
        ),
        lines(
          `var checked ${name}`,
          checked('json.Unmarshal(raw, &checked)', 'return nil, err')
        ),
        'return raw, nil'
      )
    )
  }

  throw new Error(`Unsupported named Go contract: ${name} (${value.kind})`)
}

function emitFragment(
  module: ContractModule,
  emit: (context: GoContext) => string,
  extraNames: readonly string[] = [],
  {
    names: aliases = {},
    privateNames = new Set(),
    collapseNullable = false
  }: GoOptions = {}
): GoFragment {
  const names = new GoNames('declarations')

  for (const definition of module.definitions.values()) {
    names.add(aliases[definition.name] ?? typeName(definition.name))
  }

  for (const name of extraNames) names.add(name)

  const context: GoContext = {
    module,
    imports: new Set(),
    names,
    privateNames,
    aliases,
    collapseNullable
  }

  return { source: emit(context), imports: context.imports }
}

export function emitGoDeclarations(
  module: ContractModule,
  extraNames: readonly string[] = [],
  options?: GoOptions
) {
  return emitFragment(
    module,
    context =>
      sourceFile(
        [...module.definitions.values()]
          .filter(definition => !options?.externalNames?.has(definition.name))
          .map(definition => emitGoDefinition(definition, context))
      ),
    extraNames,
    options
  )
}

export function goContracts(
  packageName: string,
  module: ContractModule,
  options?: GoOptions
) {
  return goFile(packageName, emitGoDeclarations(module, [], options))
}

export function goPayload(wireName: string, schema: ResolvedSchema) {
  if (schema.shape.kind !== 'object') {
    throw new Error('Payload must be object')
  }

  const name = typeName(schema.name)

  return emitFragment(contractModule([schema]), context =>
    sourceFile(
      'const ' + name + 'Name = ' + quoted(wireName),
      emitGoDefinition(schema, context),
      'func (*' + name + ') NodePayload() {}'
    )
  )
}
