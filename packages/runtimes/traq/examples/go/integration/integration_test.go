package integration

import (
	"testing"

	commonmark "github.com/traPtitech/traq-flavored-markdown/packages/plugins/commonmark/go"
	extensions "github.com/traPtitech/traq-flavored-markdown/packages/plugins/extensions/go"
	traq "github.com/traPtitech/traq-flavored-markdown/packages/plugins/traq/go"
	"github.com/traPtitech/traq-flavored-markdown/packages/profiles/traq/go"
	"github.com/traPtitech/traq-flavored-markdown/packages/sdk/go"
)

var testPayloads = markdown.CombinePayloadFactories(commonmark.NewPayload, extensions.NewPayload, traq.NewPayload)

func TestInjectedPayloadFactoryAcceptsLegacyTableKind(t *testing.T) {
	if _, ok := testPayloads("extensions.table_header_row").(*extensions.HeaderRow); !ok {
		t.Fatal("legacy table row failed to resolve through the injected factory")
	}
}

var traqRecipe = traqprofile.V1()
var commonMarkRecipe = markdown.GrammarRecipe{
	Plugins: []string{"commonmark/core", "commonmark/html"},
	Before: []markdown.RulePrecedence{
		{Phase: "inline", Rule: "commonmark/html/html", Anchor: "commonmark/core/entity"},
		{Phase: "block", Rule: "commonmark/html/html", Anchor: "commonmark/core/heading"},
	},
}
