// Generated from Rust grammar recipes. Do not edit.
package jp.traq.markdown.profile.traq

import jp.traq.markdown.sdk.Grammar
import jp.traq.markdown.sdk.Plugin

val minimal = Grammar.of(
    "traq/v1",
    Plugin("commonmark/core"),
)

val commonmark = Grammar.of(
    "commonmark",
    Plugin("commonmark/autolink"),
    Plugin("commonmark/code"),
    Plugin("commonmark/core"),
    Plugin("commonmark/emphasis"),
    Plugin("commonmark/entity"),
    Plugin("commonmark/escape"),
    Plugin("commonmark/fence"),
    Plugin("commonmark/heading"),
    Plugin("commonmark/html"),
    Plugin("commonmark/image"),
    Plugin("commonmark/indented"),
    Plugin("commonmark/link"),
    Plugin("commonmark/list"),
    Plugin("commonmark/newline"),
    Plugin("commonmark/quote"),
    Plugin("commonmark/thematic"),
)

val v1 = Grammar.of(
    "traq/v1",
    Plugin("commonmark/autolink"),
    Plugin("commonmark/code"),
    Plugin("commonmark/core"),
    Plugin("commonmark/emphasis"),
    Plugin("commonmark/entity"),
    Plugin("commonmark/escape"),
    Plugin("commonmark/fence"),
    Plugin("commonmark/heading"),
    Plugin("commonmark/image"),
    Plugin("commonmark/indented"),
    Plugin("commonmark/link"),
    Plugin("commonmark/list"),
    Plugin("commonmark/newline"),
    Plugin("commonmark/quote"),
    Plugin("commonmark/thematic"),
    Plugin("extensions/linkify"),
    Plugin("extensions/mark"),
    Plugin("extensions/math"),
    Plugin("extensions/strikethrough"),
    Plugin("extensions/table"),
    Plugin("traq/references"),
    Plugin("traq/spacing"),
    Plugin("traq/spoiler", "bang"),
    Plugin("traq/stamp"),
)
