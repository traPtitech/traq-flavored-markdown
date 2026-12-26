package jp.traq.markdown.profile.traq

import jp.traq.markdown.sdk.Grammar
import jp.traq.markdown.sdk.Plugin
import jp.traq.markdown.plugins.commonmark.schema as commonmarkSchema
import jp.traq.markdown.plugins.extensions.schema as extensionsSchema
import jp.traq.markdown.plugins.traq.schema as traqSchema

val schema = commonmarkSchema + extensionsSchema + traqSchema

/** Select plugins using the same rule order as [v1]. */
fun grammarOf(vararg plugins: Plugin): Grammar = Grammar.of(v1.order, *plugins)
