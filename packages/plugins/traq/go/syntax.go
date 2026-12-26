package traq

import "github.com/traPtitech/traq-flavored-markdown/packages/core/go/syntax"

const (
	SyntaxReferences syntax.Plugin = "traq/references"
	SyntaxStamp      syntax.Plugin = "traq/stamp"
	SyntaxSpacing    syntax.Plugin = "traq/spacing"
)

// SyntaxSpoiler preserves the current delimiter when options omit it.
func SyntaxSpoiler(options SpoilerOptions) syntax.Selection {
	const plugin syntax.Plugin = "traq/spoiler"
	if options.Delimiter == "" {
		return plugin
	}

	return plugin.Variant(string(options.Delimiter))
}
