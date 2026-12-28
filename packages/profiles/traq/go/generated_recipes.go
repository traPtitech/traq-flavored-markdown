// Code generated from Rust grammar recipes. DO NOT EDIT.
package traqprofile

import "github.com/traPtitech/traq-flavored-markdown/packages/sdk/go"

var minimalGrammar = mustGrammar(
	"traq/v1",
	markdown.Plugin("commonmark/core"),
)

var commonMarkGrammar = mustGrammar(
	"commonmark",
	markdown.Plugin("commonmark/autolink"),
	markdown.Plugin("commonmark/code"),
	markdown.Plugin("commonmark/core"),
	markdown.Plugin("commonmark/emphasis"),
	markdown.Plugin("commonmark/entity"),
	markdown.Plugin("commonmark/escape"),
	markdown.Plugin("commonmark/fence"),
	markdown.Plugin("commonmark/heading"),
	markdown.Plugin("commonmark/html"),
	markdown.Plugin("commonmark/image"),
	markdown.Plugin("commonmark/indented"),
	markdown.Plugin("commonmark/link"),
	markdown.Plugin("commonmark/list"),
	markdown.Plugin("commonmark/newline"),
	markdown.Plugin("commonmark/quote"),
	markdown.Plugin("commonmark/thematic"),
)

var v1Grammar = mustGrammar(
	"traq/v1",
	markdown.Plugin("commonmark/autolink"),
	markdown.Plugin("commonmark/code"),
	markdown.Plugin("commonmark/core"),
	markdown.Plugin("commonmark/emphasis"),
	markdown.Plugin("commonmark/entity"),
	markdown.Plugin("commonmark/escape"),
	markdown.Plugin("commonmark/fence"),
	markdown.Plugin("commonmark/heading"),
	markdown.Plugin("commonmark/image"),
	markdown.Plugin("commonmark/indented"),
	markdown.Plugin("commonmark/link"),
	markdown.Plugin("commonmark/list"),
	markdown.Plugin("commonmark/newline"),
	markdown.Plugin("commonmark/quote"),
	markdown.Plugin("commonmark/thematic"),
	markdown.Plugin("extensions/linkify"),
	markdown.Plugin("extensions/mark"),
	markdown.Plugin("extensions/math"),
	markdown.Plugin("extensions/strikethrough"),
	markdown.Plugin("extensions/table"),
	markdown.Plugin("traq/references"),
	markdown.Plugin("traq/spacing"),
	markdown.Plugin("traq/spoiler").Variant("bang"),
	markdown.Plugin("traq/stamp"),
)
