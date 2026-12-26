// Generated from the traQ v1 recipe. Do not edit.
package jp.traq.markdown.profile.traq

import jp.traq.markdown.sdk.Grammar
import jp.traq.markdown.sdk.Plugin

val v1 = Grammar.of(
    "traq/v1",
    Plugin("commonmark/core"),
    Plugin("commonmark/fence"),
    Plugin("commonmark/indented"),
    Plugin("commonmark/heading"),
    Plugin("commonmark/thematic"),
    Plugin("commonmark/quote"),
    Plugin("commonmark/list"),
    Plugin("commonmark/escape"),
    Plugin("commonmark/code"),
    Plugin("commonmark/emphasis"),
    Plugin("commonmark/link"),
    Plugin("commonmark/image"),
    Plugin("commonmark/autolink"),
    Plugin("commonmark/entity"),
    Plugin("commonmark/newline"),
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
