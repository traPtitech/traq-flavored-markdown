package traqruntime

import (
	"bytes"
	"errors"
	"testing"

	"github.com/traPtitech/traq-flavored-markdown/packages/profiles/traq/go"
	"github.com/traPtitech/traq-flavored-markdown/packages/sdk/go"
)

func TestTraqRuntimeRequiresItsWasmContract(t *testing.T) {
	// Preserve the protocol, extension IDs and offsets while changing both
	// the advertised contract and configuration replies.
	other := bytes.ReplaceAll(bundledWasm, []byte(wasmContractID), bytes.Repeat([]byte("0"), len(wasmContractID)))
	if bytes.Equal(other, bundledWasm) {
		t.Fatal("missing generated contract ID in bundled Wasm")
	}

	runtime, err := NewRuntimeFromWasm(t.Context(), other)
	if runtime != nil {
		runtime.Close()
		t.Fatal("traQ opened an incompatible Wasm contract")
	}

	var detail *markdown.Error
	if !errors.As(err, &detail) || detail.Code != markdown.ErrorCodeContractMismatch {
		t.Fatalf("expected contract mismatch at startup, got %v", err)
	}

	custom, err := markdown.NewRuntime(t.Context(), other, traqprofile.RuntimeOptions())
	if err != nil {
		t.Fatal(err)
	}
	defer custom.Close()

	if _, err := custom.NewParser(t.Context(), traqprofile.V1()); err != nil {
		t.Fatalf("generic SDK refused a self-consistent contract: %v", err)
	}
}
