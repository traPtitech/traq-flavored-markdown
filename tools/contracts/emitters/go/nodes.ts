import type { ContractShape } from '../../model/ir.ts'
import type { NodeModule } from '../../model/nodes.ts'
import type { NodeStructure } from '../../model/structure.ts'
import { block, lines, quoted, sections } from '../source.ts'
import { emitGoDeclarations } from './declarations.ts'
import { fieldName } from './names.ts'
import {
  goFile,
  goFragment,
  goFunction,
  inlineFunction,
  mergeGo,
  typeName
} from './types.ts'

// Only these shapes are completely validated by the binary reader.
function scalarDecoder(name: string, shape: ContractShape) {
  if (shape.kind !== 'object') return
  if (shape.fields.length === 0) {
    return `func (*${name}) DecodeScalar(key,value string) bool { return key=="" && value=="" }`
  }

  const field = shape.fields[0]
  if (
    shape.fields.length !== 1 ||
    !field?.required ||
    !field.name ||
    field.shape.kind !== 'string' ||
    field.shape.minLength !== undefined ||
    field.shape.maxLength !== undefined
  ) {
    return
  }

  return goFunction(
    `func (p *${name}) DecodeScalar(key,value string) bool`,
    `if key != ${quoted(field.name)} {return false}`,
    `p.${fieldName(field.name)}=value`,
    'return true'
  )
}

export function goNodes(module: NodeModule, packageName = 'nodes') {
  const nodes = module.nodes.map(({ kind, schema, structure }) => ({
    kind,
    name: typeName(schema.name),
    shape: schema.shape,
    structure
  }))

  return goFile(
    packageName,
    mergeGo(
      emitGoDeclarations(module, {
        reservedNames: ['NewPayload', ...nodes.map(({ name }) => name + 'Name')]
      }),
      goFragment(
        sections(
          nodes.map(({ kind, name, structure, shape }) =>
            sections(
              `const ${name}Name = ${quoted(kind)}`,
              `func (*${name}) NodePayload() {}`,
              `func (*${name}) NodeKind() string { return ${name}Name }`,
              scalarDecoder(name, shape),
              goStructure(name, structure)
            )
          ),
          goFunction(
            'func NewPayload(kind string) ast.Payload',
            block(
              'switch kind {',
              lines(
                nodes.map(({ name }) => `case ${name}Name: return &${name}{}`)
              )
            ),
            'return nil'
          )
        ),
        ['ast']
      )
    )
  )
}

function goStructure(name: string, structure: NodeStructure) {
  const strings = (values: readonly string[]) =>
    `[]string{${values.map(value => quoted(value)).join(',')}}`

  const children = structure.children
  const fields = [`Kind:${quoted(children.kind)}`]

  if ('roles' in children) {
    fields.push(
      `Roles:${strings(children.roles)}`,
      `Nonempty:${children.nonempty}`
    )
  }

  if ('types' in children) {
    fields.push(
      `Types:${strings(children.types)}`,
      `Nonempty:${children.nonempty}`
    )
  }

  if (children.kind === 'sequence') {
    fields.push(
      `Prefix:${strings(children.prefix)}`,
      `Rest:${quoted(children.rest)}`,
      `HasArity:${children.arityField !== undefined}`
    )
  }

  const parents = structure.parents
    ? `Parents:${strings(structure.parents)},`
    : ''

  return sections(
    inlineFunction(
      `func (*${name}) NodeStructure() ast.NodeStructure`,
      `ast.NodeStructure{Role:${quoted(structure.role)},${parents}Children:ast.ChildStructure{${fields.join(',')}}}`
    ),
    children.kind === 'sequence' &&
      children.arityField !== undefined &&
      inlineFunction(
        `func (value *${name}) ChildArity() int`,
        `len(value.${fieldName(children.arityField)})`
      )
  )
}
