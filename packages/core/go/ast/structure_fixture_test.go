package ast_test

import (
	"encoding/json"
	"os"
	"testing"

	"github.com/traPtitech/traq-flavored-markdown/packages/core/go/ast"
	"github.com/traPtitech/traq-flavored-markdown/packages/profiles/traq/go"
)

func TestSharedDocumentStructuralContract(t *testing.T) {
	raw, err := os.ReadFile("../../../../tests/fixtures/document-structure.json")

	if err != nil {
		t.Fatal(err)
	}

	var fixtures []struct {
		Name     string          `json:"name"`
		Valid    bool            `json:"valid"`
		Document json.RawMessage `json:"document"`
	}

	if err := json.Unmarshal(raw, &fixtures); err != nil {
		t.Fatal(err)
	}

	for _, fixture := range fixtures {
		t.Run(fixture.Name, func(t *testing.T) {
			_, err := ast.DecodeDocument(fixture.Document, traqprofile.NewPayload)

			if (err == nil) != fixture.Valid {
				t.Fatalf("valid=%t: %v", fixture.Valid, err)
			}
		})
	}
}
