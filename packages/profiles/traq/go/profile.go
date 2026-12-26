package traqprofile

import "github.com/traPtitech/traq-flavored-markdown/packages/sdk/go"

// Minimal returns the base grammar for selecting individual features.
func Minimal() markdown.Grammar { return minimalGrammar }

// CommonMark returns the full CommonMark grammar, including HTML.
func CommonMark() markdown.Grammar { return commonMarkGrammar }

// V1 returns the traQ v1 grammar.
func V1() markdown.Grammar { return v1Grammar }

// GrammarOf selects plugins under the default traQ rule order.
func GrammarOf(selections ...markdown.Selection) (markdown.Grammar, error) {
	return markdown.GrammarOf(v1Grammar.Order(), selections...)
}

func mustGrammar(order string, selections ...markdown.Selection) markdown.Grammar {
	grammar, err := markdown.GrammarOf(order, selections...)
	if err != nil {
		panic(err)
	}

	return grammar
}
