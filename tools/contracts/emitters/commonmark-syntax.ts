import { quoted } from '../model/schema.ts'
import { GoNames, fieldName } from './go-names.ts'
import { goFile, goFragment } from './go-types.ts'
import { enumName, indent, quote } from './kotlin-types.ts'
import { block, lines, sourceFile } from './source.ts'

export function commonmarkSyntax(members: readonly string[]) {
  if (!members.length) throw new Error('Missing CommonMark syntax exports')

  const names = new GoNames('CommonMark syntax')
  const plugins = members.map(member => {
    if (!/^[a-z][a-z0-9]*(?:_[a-z][a-z0-9]*)*$/.test(member)) {
      throw new Error('Invalid CommonMark syntax member: ' + member)
    }

    return {
      member,
      key: 'commonmark/' + member,
      goName: names.add('Syntax' + fieldName(member))
    }
  })

  const header = '// Generated from Rust syntax declarations. Do not edit.'
  const typescript = sourceFile(
    lines(
      header,
      "import { definePlugin } from '@traq-flavored-markdown/core'"
    ),
    block(
      'export const syntax = Object.freeze({',
      plugins.map(
        ({ member, key }) => `${member}: definePlugin(${quoted(key)}),`
      ),
      '})'
    )
  )

  const constants = block(
    'const (',
    plugins.map(
      ({ goName, key }) => `${goName} syntax.Plugin = ${quoted(key)}`
    ),
    ')'
  )

  const go = goFile('commonmark', goFragment(constants, ['syntax']))

  const kotlin = sourceFile(
    lines(header, 'package jp.traq.markdown.plugins.commonmark'),
    'import jp.traq.markdown.core.grammar.Plugin',
    block(
      'object Syntax {',
      plugins.map(({ member, key }) =>
        indent(`val ${enumName(member)} = Plugin(${quote(key)})`)
      )
    )
  )

  return { typescript, go, kotlin }
}
