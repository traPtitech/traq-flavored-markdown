package integration

import (
	"os"
	"testing"

	commonmark "github.com/traPtitech/traq-flavored-markdown/packages/plugins/commonmark/go"
	"github.com/traPtitech/traq-flavored-markdown/packages/profiles/traq/go"
	"github.com/traPtitech/traq-flavored-markdown/packages/sdk/go"
)

var traqGrammar = traqprofile.V1()

func commonMarkGrammar(t *testing.T) markdown.Grammar {
	t.Helper()

	grammar, err := markdown.GrammarOf("commonmark", commonmark.SyntaxCore, commonmark.SyntaxHTML)
	if err != nil {
		t.Fatal(err)
	}

	return grammar
}

func readWasm(t *testing.T) []byte {
	t.Helper()
	bytes, err := os.ReadFile("../../../packages/runtimes/traq/go/parser.wasm")

	if err != nil {
		t.Fatal(err)
	}

	return bytes
}
