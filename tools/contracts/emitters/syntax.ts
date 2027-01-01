import type { SyntaxContract } from '../model/syntax.ts'
import { GoNames, fieldName } from './go/names.ts'
import { goFile, goFragment } from './go/source.ts'
import { enumName, kotlinIdentifier, packageName } from './kotlin/names.ts'
import { indent, quote } from './kotlin/source.ts'
import { block, lines, quoted, sections, sourceFile } from './source.ts'

const header = '// Generated from Rust syntax declarations. Do not edit.'

type Plugins = SyntaxContract['plugins']

function typescriptSyntax(plugins: Plugins) {
  const configurable = plugins.some(plugin => plugin.delimiters)
  const imports = configurable ? 'definePlugin, defineVariant' : 'definePlugin'

  return sourceFile(
    lines(header, `import { ${imports} } from '@traq-flavored-markdown/core'`),
    plugins.map(({ member, key, delimiters }) => {
      if (!delimiters) return

      const name = fieldName(member)
      const choices = member + 'Delimiters'
      const base = member + 'Base'

      return sections(
        `const ${base} = definePlugin(${quoted(key)})`,
        block(
          `const ${choices} = Object.freeze({`,
          delimiters.map(
            ({ marker, variant }) => `[${quoted(marker)}]: ${quoted(variant)},`
          ),
          '} as const)'
        ),
        `export type ${name}Options = { readonly delimiter?: keyof typeof ${choices} }`,
        block(
          `type ${name}Plugin = typeof ${base} & {`,
          `readonly variant?: (typeof ${choices})[keyof typeof ${choices}]`
        ),
        block(
          `function ${member}Factory({ delimiter }: ${name}Options = {}): ${name}Plugin {`,
          sections(
            `if (delimiter === undefined) return ${base}`,
            block(
              `if (typeof delimiter !== 'string' || !Object.hasOwn(${choices}, delimiter)) {`,
              `throw new TypeError('Unknown ${member} delimiter')`
            ),
            `return defineVariant(${base}, ${choices}[delimiter])`
          )
        )
      )
    }),
    block(
      'export const syntax = Object.freeze({',
      plugins.map(({ member, key, delimiters }) =>
        delimiters
          ? `${member}: ${member}Factory,`
          : `${member}: definePlugin(${quoted(key)}),`
      ),
      '})'
    )
  )
}

function goSyntax(group: string, plugins: Plugins) {
  const names = new GoNames(group + ' syntax')
  const constants: string[] = []
  const functions: string[] = []

  for (const { member, key, delimiters } of plugins) {
    const name = fieldName(member)
    const exported = names.add('Syntax' + name)
    if (!delimiters) {
      constants.push(`${exported} syntax.Plugin = ${quoted(key)}`)
      continue
    }

    const delimiter = names.add(name + 'Delimiter')
    const options = names.add(name + 'Options')
    functions.push(
      sections(
        `type ${delimiter} string`,
        block(
          'const (',
          delimiters.map(
            ({ variant }) =>
              `${names.add(name + fieldName(variant))} ${delimiter} = ${quoted(variant)}`
          ),
          ')'
        ),
        block(`type ${options} struct {`, `Delimiter ${delimiter}`),
        block(
          `func ${exported}(options ${options}) syntax.Selection {`,
          sections(
            `const plugin syntax.Plugin = ${quoted(key)}`,
            block('if options.Delimiter == "" {', 'return plugin'),
            'return plugin.Variant(string(options.Delimiter))'
          )
        )
      )
    )
  }

  const declarations = sections(
    constants.length > 0 && block('const (', constants, ')'),
    functions
  )
  return goFile(group, goFragment(declarations, ['syntax']))
}

function kotlinSyntax(group: string, plugins: Plugins) {
  return sourceFile(
    lines(header, 'package ' + packageName('plugins.' + group)),
    'import jp.traq.markdown.core.grammar.Plugin',
    plugins.map(({ member, delimiters }) => {
      if (!delimiters) return

      const name = fieldName(member)
      return sections(
        block(
          lines(
            `enum class ${name}Delimiter(`,
            indent('internal val variant: String,'),
            ') {'
          ),
          delimiters.map(({ variant }) =>
            indent(`${enumName(variant)}(${quote(variant)}),`)
          )
        ),
        block(
          `data class ${name}Options(`,
          indent(`val delimiter: ${name}Delimiter? = null,`),
          ')'
        )
      )
    }),
    block(
      'object Syntax {',
      sections(
        lines(
          plugins.map(
            ({ member, key, delimiters }) =>
              !delimiters &&
              indent(`val ${enumName(member)} = Plugin(${quote(key)})`)
          )
        ),
        plugins.map(({ member, key, delimiters }) => {
          if (!delimiters) return

          const options = fieldName(member) + 'Options'
          return indent(
            `fun ${kotlinIdentifier(member)}(options: ${options} = ${options}()): Plugin = Plugin(${quote(key)}, options.delimiter?.variant)`
          )
        })
      )
    )
  )
}

export function pluginSyntax({ group, plugins }: SyntaxContract) {
  return {
    typescript: typescriptSyntax(plugins),
    go: goSyntax(group, plugins),
    kotlin: kotlinSyntax(group, plugins)
  }
}
