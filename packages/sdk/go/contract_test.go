package markdown

import (
	"bytes"
	"context"
	"os"
	"strings"
	"testing"
)

func TestContractMismatch(t *testing.T) {
	wasm, err := os.ReadFile("../../runtimes/traq/go/parser.wasm")

	if err != nil {
		t.Fatal(err)
	}

	if !bytes.Contains(wasm, []byte(protocolID)) {
		t.Fatal("missing parser protocol ID")
	}

	other := bytes.ReplaceAll(wasm, []byte(protocolID), []byte(strings.Repeat("0", len(protocolID))))
	r, err := NewRuntime(context.Background(), other, RuntimeOptions{Payloads: CombinePayloadFactories()})
	if r != nil || err == nil ||
		!strings.Contains(err.Error(), "does not match") {
		t.Fatal(err)
	}

	if _, err := NewRuntime(context.Background(), []byte{0, 97, 115, 109, 1, 0, 0, 0}, RuntimeOptions{Payloads: CombinePayloadFactories()}); err == nil {
		t.Fatal("accepted empty Wasm")
	}
}
