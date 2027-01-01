package example

import (
	"encoding/json"
	"os"
	"reflect"
	"testing"

	"example.com/contract/nodes"
	"github.com/traPtitech/traq-flavored-markdown/packages/core/go/ast"
)

type wireCase struct {
	Name     string
	Input    json.RawMessage
	Expected map[string]any
	TFMB     []byte
}

func sharedCases(t *testing.T) []wireCase {
	t.Helper()
	raw, err := os.ReadFile("cases.json")
	if err != nil {
		t.Fatal(err)
	}

	var cases []wireCase
	if err := json.Unmarshal(raw, &cases); err != nil {
		t.Fatal(err)
	}

	return cases
}

func TestSharedJSONCases(t *testing.T) {
	for _, tc := range sharedCases(t) {
		t.Run(tc.Name, func(t *testing.T) {
			var settings Settings
			err := json.Unmarshal(tc.Input, &settings)
			if tc.Expected == nil {
				if err == nil {
					t.Fatalf("accepted %s", tc.Input)
				}

				return
			}

			if err != nil {
				t.Fatal(err)
			}

			wire, err := json.Marshal(settings)
			if err != nil {
				t.Fatal(err)
			}

			var decoded Settings
			if err := json.Unmarshal(wire, &decoded); err != nil {
				t.Fatal(err)
			}

			if !reflect.DeepEqual(settings, decoded) {
				t.Fatalf("round trip changed %#v to %#v", settings, decoded)
			}

			assertSettings(t, decoded, tc.Expected)
		})
	}
}

func TestSharedTFMBFrames(t *testing.T) {
	layoutBytes, err := os.ReadFile("layout.json")
	if err != nil {
		t.Fatal(err)
	}

	// A distinct encoder exercises the writer instead of returning the retained frame.
	compile := func() *ast.Layout {
		layout, err := ast.CompileLayout(layoutBytes, ast.LayoutOptions{})
		if err != nil {
			t.Fatal(err)
		}

		return layout
	}
	reader, writer := compile(), compile()

	for _, tc := range sharedCases(t) {
		if tc.TFMB == nil {
			continue
		}

		t.Run(tc.Name, func(t *testing.T) {
			document, err := reader.Decode(tc.TFMB, "x", nodes.NewPayload)
			if tc.Expected == nil {
				if err == nil {
					t.Fatal("accepted invalid TFMB payload")
				}

				return
			}

			if err != nil {
				t.Fatal(err)
			}

			settings, err := document.Children()[0].PayloadAs[nodes.Settings]()
			if err != nil {
				t.Fatal(err)
			}

			assertSettings(t, settings, tc.Expected)
			encoded, err := writer.Encode(document)
			if err != nil || encoded != string(tc.TFMB) {
				t.Fatalf("TFMB round trip changed frame: %x, %v", encoded, err)
			}
		})
	}
}

func assertSettings(t *testing.T, settings any, expected map[string]any) {
	t.Helper()
	wire, err := json.Marshal(settings)
	if err != nil {
		t.Fatal(err)
	}

	var got map[string]any
	if err := json.Unmarshal(wire, &got); err != nil {
		t.Fatal(err)
	}

	if !reflect.DeepEqual(got, expected) {
		t.Fatalf("encoded %s, want %v", wire, expected)
	}
}
