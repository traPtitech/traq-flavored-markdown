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

func loadV1() markdown.Grammar {
	var recipe markdown.GrammarRecipe
	if err := json.Unmarshal(v1JSON, &recipe); err != nil {
		panic(err)
	}

	return markdown.NewGrammar(recipe)
}
