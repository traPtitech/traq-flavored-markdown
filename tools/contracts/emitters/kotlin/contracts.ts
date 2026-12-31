import type { ContractModule } from '../../model/module.ts'
import type { NodeModule } from '../../model/nodes.ts'
import { lines, sourceFile } from '../source.ts'
import { definition } from './declarations.ts'
import { nodeBuilder, nodeSchema } from './payload.ts'
import { type KotlinOptions, type KotlinPlan, planKotlin } from './plan.ts'

export function kotlinContracts(
  pkg: string,
  module: ContractModule,
  options: KotlinOptions = {}
) {
  return emitKotlin(planKotlin(pkg, module, options))
}

export function kotlinNodes(pkg: string, module: NodeModule) {
  return emitKotlin(planKotlin(pkg, module))
}

function emitKotlin({ pkg, imports, declarations, nodes }: KotlinPlan) {
  const serializers = [
    imports.spans && 'SpanSerializer::class',
    !nodes &&
      imports.lists &&
      'jp.traq.markdown.sdk.SnapshotListSerializer::class'
  ].filter(Boolean)

  return sourceFile(
    lines(
      '// Generated from Rust contracts. Do not edit.',
      serializers.length > 0 &&
        '@file:kotlinx.serialization.UseSerializers(' +
          serializers.join(', ') +
          ')',
      'package ' + pkg
    ),
    lines(
      !nodes && imports.lists && 'import jp.traq.markdown.core.SnapshotList',
      imports.spans && 'import jp.traq.markdown.core.Span',
      !nodes &&
        imports.scalarCount &&
        'import jp.traq.markdown.core.unicodeScalarCount',
      nodes && 'import jp.traq.markdown.core.*',
      nodes && 'import jp.traq.markdown.core.schema.*',
      imports.valueClasses && 'import kotlin.jvm.JvmInline',
      !nodes && 'import kotlinx.serialization.SerialName',
      !nodes && 'import kotlinx.serialization.Serializable'
    ),
    declarations.map(declaration => definition(declaration, !nodes)),
    nodes?.map(nodeBuilder),
    nodes &&
      lines('val schema = DocumentSchema(mapOf(', nodes.map(nodeSchema), '))')
  )
}
