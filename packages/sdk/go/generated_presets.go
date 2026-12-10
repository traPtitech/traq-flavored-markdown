// Code generated from Rust preset exports. DO NOT EDIT.

package markdown

// GrammarPresetID identifies a supported grammar preset.
type GrammarPresetID string

const (
	GrammarCommonMark GrammarPresetID = "commonmark"
	GrammarTraqV1     GrammarPresetID = "traq.v1"
)

// IsGrammarPresetID reports whether value names a built-in grammar.
func IsGrammarPresetID(value string) bool {
	switch GrammarPresetID(value) {
	case GrammarCommonMark, GrammarTraqV1:
		return true
	}
	return false
}
