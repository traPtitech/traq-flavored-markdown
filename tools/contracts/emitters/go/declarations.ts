import type { ContractModule } from '../../model/module.ts'
import {
  type Source,
  block,
  lines,
  quoted,
  sections,
  sourceFile
} from '../source.ts'
import { decodeFields, decoder } from './decode.ts'
import {
  type GoDeclaration,
  type GoOptions,
  type GoPlan,
  planGo
} from './plan.ts'
import {
  type GoFragment,
  type GoImport,
  checked,
  fields,
  goFile,
  goFunction,
  goType
} from './source.ts'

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
  value: Extract<GoDeclaration, { kind: 'object' }>,
  imports: Set<GoImport>
) {
  const { name } = value
  return sections(
    block(`type ${name} struct {`, fields(value.fields)),
    contractDecoder(
      name,
      lines(
        'object, err := contract.Object(raw)',
        'if err != nil { return err }'
      ),
      `var decoded ${name}`,
      decodeFields(value.fields, imports, 'decoded'),
      lines('*value = decoded', 'return nil')
    )
  )
}

function enumDeclaration(
  { name, constantType, entries }: Extract<GoDeclaration, { kind: 'enum' }>,
  imports: Set<GoImport>
) {
  imports.add('json')
  imports.add('contract')
  const choices = entries.map(entry => quoted(entry.key)).join(', ')

  return sections(
    `type ${name} string`,
    block(
      'const (',
      lines(
        entries.map(
          entry => `${entry.name} ${constantType} = ${quoted(entry.key)}`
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
  {
    name,
    tagField,
    discriminator,
    variants
  }: Extract<GoDeclaration, { kind: 'union' }>,
  imports: Set<GoImport>
) {
  imports.add('json')
  imports.add('fmt')
  imports.add('contract')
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
              `var decoded ${variant.name}`,
              decodeFields(variant.fields, imports, 'decoded', false, [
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
      const tagged = `struct { ${tagField} string \`json:"${discriminator}"\`; *${variant.name} }{${tagField}: ${quoted(variant.tag)}, ${variant.name}: value.${variant.member}}`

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
      lines(variants.map(variant => `${variant.member} *${variant.name}`))
    ),
    variants.map(variant =>
      block(`type ${variant.name} struct {`, fields(variant.fields))
    ),
    unmarshal,
    marshal
  )
}

function emitGoType(definition: GoDeclaration, imports: Set<GoImport>) {
  const { name } = definition
  switch (definition.kind) {
    case 'alias':
      return `type ${name} = ${definition.target}`
    case 'enum':
      return enumDeclaration(definition, imports)
    case 'object':
      return objectDeclaration(definition, imports)
    case 'union':
      return unionDeclaration(definition, imports)
    case 'pointerAlias':
      return `type ${name} = *${goType(definition.inner)}`

    case 'defined': {
      const { value } = definition
      const type = goType(value)
      imports.add('json')
      if (type === 'string') {
        imports.add('fmt')
        imports.add('utf8')
      }

      return sections(
        `type ${name} ${type}`,
        contractDecoder(
          name,
          lines(
            `var decoded ${type}`,
            checked(`(${decoder(value, imports)})(raw, &decoded)`)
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
  }
}

export function emitGoDeclarations(plan: GoPlan): GoFragment {
  const imports = new Set<GoImport>()
  const source = sourceFile(
    plan.definitions.map(definition =>
      lines(
        `// ${definition.name} ${definition.description}`,
        emitGoType(definition, imports)
      )
    )
  )
  plan.checkImports(imports)

  return { source, imports }
}

export function goContracts(
  packageName: string,
  module: ContractModule,
  options?: GoOptions
) {
  return goFile(packageName, emitGoDeclarations(planGo(module, options)))
}
