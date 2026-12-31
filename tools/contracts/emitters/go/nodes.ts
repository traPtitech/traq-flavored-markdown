import type { NodeModule } from '../../model/nodes.ts'
import { block, lines, quoted, sections } from '../source.ts'
import { emitGoDeclarations } from './declarations.ts'
import { type GoNode, planGoNodes } from './plan.ts'
import {
  goFile,
  goFragment,
  goFunction,
  inlineFunction,
  mergeGo
} from './source.ts'

function scalarDecoder({ receiver: name, scalar }: GoNode) {
  if (!scalar) return
  if (scalar.kind === 'empty') {
    return `func (*${name}) DecodeScalar(key,value string) bool { return key=="" && value=="" }`
  }

  const { field } = scalar

  return goFunction(
    `func (p *${name}) DecodeScalar(key,value string) bool`,
    `if key != ${quoted(field.key)} {return false}`,
    `p.${field.name}=value`,
    'return true'
  )
}

export function goNodes(module: NodeModule, packageName = 'nodes') {
  const { plan, nodes } = planGoNodes(module)

  return goFile(
    packageName,
    mergeGo(
      emitGoDeclarations(plan),
      goFragment(
        sections(
          nodes.map(node =>
            sections(
              `const ${node.name}Name = ${quoted(node.kind)}`,
              `func (*${node.receiver}) NodePayload() {}`,
              `func (*${node.receiver}) NodeKind() string { return ${node.name}Name }`,
              scalarDecoder(node),
              goStructure(node)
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

function goStructure({ receiver: name, structure, arity }: GoNode) {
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
    arity &&
      inlineFunction(
        `func (value *${name}) ChildArity() int`,
        `len(value.${arity})`
      )
  )
}
