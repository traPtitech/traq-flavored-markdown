import {
  lines,
  sourceFile
} from '../../../../tools/contracts/emitters/source.ts'
import { OutputManifest } from '../../../../tools/contracts/io/output-manifest.ts'
import {
  jsonArray,
  jsonObject,
  jsonString
} from '../../../../tools/workspace/infrastructure/json.ts'
import { kotlinSource } from '../../../../tools/workspace/paths.ts'

function parseRecipe(input: unknown) {
  const recipe = jsonObject(input, 'v1')
  const plugins = jsonArray(recipe.plugins, 'v1.plugins').map((item, index) => {
    const selection = jsonObject(item, `v1.plugins[${index}]`)
    const plugin = jsonString(selection.plugin, 'plugin')
    if (selection.variant === undefined) return { plugin }

    return { plugin, variant: jsonString(selection.variant, 'variant') }
  })

  return { order: jsonString(recipe.order, 'v1.order'), plugins }
}

// Kotlin/Native has no classpath. Embed the same recipe used by the other hosts.
export function planProfileBindings(input: unknown) {
  const recipe = parseRecipe(input)
  const json = JSON.stringify(recipe, null, 2) + '\n'
  const quote = (value: string) => JSON.stringify(value).replaceAll('$', '\\$')
  const plugins = recipe.plugins.map(({ plugin, variant }) => {
    const args = variant === undefined ? [plugin] : [plugin, variant]
    return `    Plugin(${args.map(quote).join(', ')}),`
  })

  return new OutputManifest()
    .add('profile-traq', 'packages/profiles/traq/go/v1.json', json)
    .add(
      'profile-traq',
      'packages/profiles/traq/typescript/src/generated/recipe.ts',
      sourceFile(
        '// Generated from the traQ v1 recipe. Do not edit.',
        "import { Grammar } from '@traq-flavored-markdown/sdk'",
        `export const v1 = Grammar.of(${JSON.stringify(recipe.order)}, ...${JSON.stringify(recipe.plugins)})`
      )
    )
    .add(
      'profile-traq',
      kotlinSource('profile-traq', 'profile/traq/GeneratedRecipe.kt'),
      sourceFile(
        lines(
          '// Generated from the traQ v1 recipe. Do not edit.',
          'package jp.traq.markdown.profile.traq'
        ),
        lines(
          'import jp.traq.markdown.sdk.Grammar',
          'import jp.traq.markdown.sdk.Plugin'
        ),
        lines(
          'val v1 = Grammar.of(',
          `    ${quote(recipe.order)},`,
          plugins,
          ')'
        )
      )
    )
}
