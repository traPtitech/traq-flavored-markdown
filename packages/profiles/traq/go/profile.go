package traqprofile

import (
	_ "embed"
	"encoding/json"

	"github.com/traPtitech/traq-flavored-markdown/packages/sdk/go"
)

//go:embed v1.json
var v1JSON []byte

var v1 = loadV1()

// V1 returns the traQ v1 grammar.
func V1() markdown.Grammar { return v1 }

// GrammarOf selects plugins under the default traQ rule order.
func GrammarOf(selections ...markdown.Selection) (markdown.Grammar, error) {
	return markdown.GrammarOf(v1.Order(), selections...)
}

func loadV1() markdown.Grammar {
	var configuration markdown.GrammarConfiguration
	if err := json.Unmarshal(v1JSON, &configuration); err != nil {
		panic(err)
	}

	selections := make([]markdown.Selection, len(configuration.Plugins))

	for i, entry := range configuration.Plugins {
		plugin := markdown.Plugin(entry.Plugin)
		selections[i] = plugin
		if variant := entry.Variant.Value; variant != nil {
			selections[i] = plugin.Variant(*variant)
		}
	}

	grammar, err := markdown.GrammarOf(configuration.Order, selections...)
	if err != nil {
		panic(err)
	}

	return grammar
}
