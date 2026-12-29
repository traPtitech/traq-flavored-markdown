// Code generated from Rust contracts. DO NOT EDIT.

package traq

import (
	"github.com/traPtitech/traq-flavored-markdown/packages/core/go/syntax"
)

const (
	SyntaxStamp      syntax.Plugin = "traq/stamp"
	SyntaxReferences syntax.Plugin = "traq/references"
	SyntaxSpacing    syntax.Plugin = "traq/spacing"
)

type SpoilerDelimiter string

const (
	SpoilerBang SpoilerDelimiter = "bang"
)

type SpoilerOptions struct {
	Delimiter SpoilerDelimiter
}

func SyntaxSpoiler(options SpoilerOptions) syntax.Selection {
	const plugin syntax.Plugin = "traq/spoiler"

	if options.Delimiter == "" {
		return plugin
	}

	return plugin.Variant(string(options.Delimiter))
}
