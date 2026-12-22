// Generated from the traQ v1 recipe. Do not edit.
package jp.traq.markdown.profile.traq

import jp.traq.markdown.sdk.Grammar
import jp.traq.markdown.sdk.Plugin

val v1 = Grammar.of(
    "traq/v1",
    Plugin("commonmark/core"),
    Plugin("extensions/table"),
    Plugin("extensions/math"),
    Plugin("extensions/strikethrough"),
    Plugin("extensions/mark"),
    Plugin("traq/spoiler", "bang"),
    Plugin("traq/references"),
    Plugin("traq/stamp"),
    Plugin("extensions/linkify"),
    Plugin("traq/spacing"),
)
