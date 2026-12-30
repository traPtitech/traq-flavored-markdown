import { quote as kotlinQuote } from '../../../../tools/contracts/emitters/kotlin-types.ts'
import {
  lines,
  sourceFile
} from '../../../../tools/contracts/emitters/source.ts'
import { runCommand } from '../../../../tools/contracts/io/io.ts'
import {
  jsonArray,
  jsonObject,
  jsonString
} from '../../../../tools/infrastructure/json.ts'
import { OutputManifest } from '../../../../tools/workspace/generation/output-manifest.ts'
import {
  cargoTargetDirectory,
  kotlinSource,
  repositoryRoot
} from '../../../../tools/workspace/paths.ts'

const grammarNames = {
  minimal: 'minimalGrammar',
  commonmark: 'commonMarkGrammar',
  v1: 'v1Grammar'
} as const

function parseRecipe(input: unknown, name: string) {
  const recipe = jsonObject(input, name)
  const order = jsonString(recipe.order, `${name}.order`)
  const entries = jsonArray(recipe.plugins, `${name}.plugins`)
  let previous: string | undefined

  const plugins = entries.map((item, index) => {
    const path = `${name}.plugins[${index}]`
    const selection = jsonObject(item, path)
    const plugin = jsonString(selection.plugin, `${path}.plugin`)

    if (previous !== undefined && plugin <= previous) {
      throw new Error(`Expected unique plugins in ascending order at ${path}`)
    }

    previous = plugin
    if (selection.variant === undefined) return { plugin }

    return { plugin, variant: jsonString(selection.variant, `${path}.variant`) }
  })

  return { order, plugins }
}

type Recipe = ReturnType<typeof parseRecipe> & { name: string; goName: string }

function goGrammar({ goName, order, plugins }: Recipe) {
  return lines(
    `var ${goName} = mustGrammar(`,
    `${JSON.stringify(order)},`,
    plugins.map(({ plugin, variant }) => {
      const base = `markdown.Plugin(${JSON.stringify(plugin)})`
      return variant === undefined
        ? `${base},`
        : `${base}.Variant(${JSON.stringify(variant)}),`
    }),
    ')'
  )
}

function kotlinGrammar({ name, order, plugins }: Recipe) {
  return lines(
    `val ${name} = Grammar.of(`,
    `    ${kotlinQuote(order)},`,
    plugins.map(({ plugin, variant }) => {
      const args = variant === undefined ? [plugin] : [plugin, variant]
      return `    Plugin(${args.map(kotlinQuote).join(', ')}),`
    }),
    ')'
  )
}

export async function generateProfileBindings() {
  const recipes: unknown = await runCommand(
    [
      'cargo',
      'run',
      '--locked',
      '-p',
      'traq-markdown-grammar',
      '--features',
      'contracts',
      '--bin',
      'export-traq-recipes'
    ],
    repositoryRoot
  )
    .env({ ...Bun.env, CARGO_TARGET_DIR: cargoTargetDirectory() })
    .json()

  return planProfileBindings(recipes)
}

export function planProfileBindings(input: unknown) {
  const profiles = jsonObject(input, 'recipes')

  for (const name of Object.keys(profiles)) {
    if (!Object.hasOwn(grammarNames, name)) {
      throw new Error('Unknown grammar recipe: ' + name)
    }
  }

  const recipes = Object.entries(grammarNames).map(([name, goName]) => ({
    name,
    goName,
    ...parseRecipe(profiles[name], name)
  }))

  const header = '// Generated from Rust grammar recipes. Do not edit.'

  return new OutputManifest()
    .add(
      'profile-traq',
      'packages/profiles/traq/go/generated_recipes.go',
      sourceFile(
        lines(
          '// Code generated from Rust grammar recipes. DO NOT EDIT.',
          'package traqprofile'
        ),
        'import "github.com/traPtitech/traq-flavored-markdown/packages/sdk/go"',
        recipes.map(goGrammar)
      )
    )
    .add(
      'profile-traq',
      'packages/profiles/traq/typescript/src/generated/recipes.ts',
      sourceFile(
        header,
        "import { Grammar } from '@traq-flavored-markdown/sdk'",
        recipes.map(
          ({ name, order, plugins }) =>
            `export const ${name} = Grammar.of(${JSON.stringify(order)}, ...${JSON.stringify(plugins)})`
        )
      )
    )
    .add(
      'profile-traq',
      kotlinSource('profile-traq', 'profile/traq/GeneratedRecipes.kt'),
      sourceFile(
        lines(header, 'package jp.traq.markdown.profile.traq'),
        lines(
          'import jp.traq.markdown.sdk.Grammar',
          'import jp.traq.markdown.sdk.Plugin'
        ),
        recipes.map(kotlinGrammar)
      )
    )
}
