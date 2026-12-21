package integration

import (
	"encoding/json"
	"testing"

	"github.com/traPtitech/traq-flavored-markdown/packages/profiles/traq/go"
	"github.com/traPtitech/traq-flavored-markdown/packages/sdk/go"
)

// Shared fixtures use a JSON shape independent of the public AST representation.
func documentJSON(t *testing.T, document *markdown.Document) []byte {
	t.Helper()

	type fixtureNode struct {
		Kind     string           `json:"kind"`
		Span     markdown.Span    `json:"span"`
		Data     markdown.Payload `json:"data"`
		Children []fixtureNode    `json:"children,omitempty"`
	}

	var children func([]markdown.Node) []fixtureNode
	children = func(nodes []markdown.Node) []fixtureNode {
		out := make([]fixtureNode, len(nodes))
		for i, node := range nodes {
			payload := traqprofile.NewPayload(node.Kind())
			if err := node.DecodePayload(payload); err != nil {
				t.Fatal(err)
			}

			out[i] = fixtureNode{node.Kind(), node.Span(), payload, children(node.Children())}
		}

		return out
	}

	raw, err := json.Marshal(struct {
		Source   string        `json:"source"`
		Children []fixtureNode `json:"children"`
	}{document.Source(), children(document.Children())})
	if err != nil {
		t.Fatal(err)
	}

	return raw
}
