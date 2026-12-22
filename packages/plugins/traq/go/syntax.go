package traq

import "github.com/traPtitech/traq-flavored-markdown/packages/core/go/syntax"

const (
	SyntaxSpoiler    syntax.Plugin = "traq/spoiler"
	SyntaxReferences syntax.Plugin = "traq/references"
	SyntaxStamp      syntax.Plugin = "traq/stamp"
	SyntaxSpacing    syntax.Plugin = "traq/spacing"
)

// SpoilerVariant selects the delimiter recognized by the spoiler plugin.
type SpoilerVariant string

const SyntaxSpoilerBang SpoilerVariant = "bang"

func (v SpoilerVariant) Syntax() (syntax.Plugin, string, bool) {
	return SyntaxSpoiler, string(v), true
}
