package markdown

import (
	"encoding/json"
	"errors"
	"os"
	"testing"

	binding "github.com/traPtitech/traq-flavored-markdown/packages/sdk/go/internal/wasm"
)

func artifactFixture() map[string]any {
	return map[string]any{
		"contractId": "custom",
		"protocolId": protocolID,
		"layout":     []any{},
		"catalog":    json.RawMessage(`{"groups":[],"plugins":[],"rules":[],"pluginExports":[],"orders":[]}`),
		"limits": map[string]any{
			"inputBytes": 512, "outputBytes": 1024, "memoryBytes": 65536,
			"document": map[string]int{"sourceBytes": 256, "payloadBytes": 1024, "nodes": 10, "depth": 4},
		},
	}
}

func negotiateFixture(t *testing.T, metadata map[string]any, valid bool) binding.NegotiatedContract {
	t.Helper()
	raw, err := json.Marshal(metadata)
	if err != nil {
		t.Fatal(err)
	}

	runtime := &Runtime{}
	selected, err := runtime.negotiate(raw, nil, &documentCodec{})
	var failure *Error
	if valid && err != nil {
		t.Fatal(err)
	}

	if !valid && (!errors.As(err, &failure) || failure.Code != ErrorCodeContractMismatch) {
		t.Fatalf("expected contract mismatch, got %v", err)
	}

	return selected
}

func TestNegotiatesArtifactLimits(t *testing.T) {
	contract := negotiateFixture(t, artifactFixture(), true)
	want := binding.MessageLimits{InputBytes: 512, SourceBytes: 256, OutputBytes: 1024}
	if contract.Limits == nil || *contract.Limits != want {
		t.Fatalf("expected artifact limits %+v, got %+v", want, contract.Limits)
	}
}

func TestArtifactMetadataRejectsInvalidFields(t *testing.T) {
	for name, value := range map[string]any{"contractId": "", "extensions": nil} {
		t.Run(name, func(t *testing.T) {
			metadata := artifactFixture()
			metadata[name] = value
			negotiateFixture(t, metadata, false)
		})
	}

	t.Run("case-sensitive protocol ID", func(t *testing.T) {
		metadata := artifactFixture()
		metadata["ProtocolID"] = metadata["protocolId"]
		delete(metadata, "protocolId")
		negotiateFixture(t, metadata, false)
	})
}

func TestSharedArtifactContracts(t *testing.T) {
	for _, name := range []string{"tfmb-layout", "wasm-limits"} {
		t.Run(name, func(t *testing.T) {
			checkArtifactCases(t, name)
		})
	}
}

func checkArtifactCases(t *testing.T, name string) {
	raw, err := os.ReadFile("../../../tests/fixtures/" + name + ".json")
	if err != nil {
		t.Fatal(err)
	}

	var fixtures []struct {
		Name       string
		Valid      *bool
		Layout     json.RawMessage
		SourceText json.RawMessage
		Limits     json.RawMessage
	}

	if err := json.Unmarshal(raw, &fixtures); err != nil {
		t.Fatal(err)
	}

	if len(fixtures) == 0 {
		t.Fatal("empty artifact fixture")
	}

	for _, fixture := range fixtures {
		t.Run(fixture.Name, func(t *testing.T) {
			if fixture.Valid == nil || (name == "tfmb-layout" && fixture.Layout == nil) || (name == "wasm-limits" && fixture.Limits == nil) {
				t.Fatal("incomplete artifact fixture")
			}

			metadata := artifactFixture()
			if name == "tfmb-layout" {
				metadata["layout"] = fixture.Layout
				if fixture.SourceText != nil {
					metadata["sourceText"] = fixture.SourceText
				}
			} else {
				metadata["limits"] = fixture.Limits
			}

			negotiateFixture(t, metadata, *fixture.Valid)
		})
	}
}
