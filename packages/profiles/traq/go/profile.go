package traqprofile

import (
	_ "embed"
	"encoding/json"

	"github.com/traPtitech/traq-flavored-markdown/packages/sdk/go"
)

//go:embed v1.json
var v1JSON []byte

// V1 returns a fresh copy of the traQ v1 grammar recipe.
func V1() markdown.GrammarRecipe {
	var recipe markdown.GrammarRecipe
	if err := json.Unmarshal(v1JSON, &recipe); err != nil {
		panic(err)
	}

	return recipe
}
