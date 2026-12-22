package jp.traq.markdown.profile.traq

import jp.traq.markdown.sdk.Grammar
import jp.traq.markdown.sdk.Plugin
import jp.traq.markdown.plugins.commonmark.schema as commonmark
import jp.traq.markdown.plugins.extensions.schema as extensions
import jp.traq.markdown.plugins.traq.schema as traq

val schema = commonmark + extensions + traq

/** Select plugins using the same rule order as [v1]. */
fun grammarOf(vararg plugins: Plugin): Grammar = Grammar.of(v1.order, *plugins)
