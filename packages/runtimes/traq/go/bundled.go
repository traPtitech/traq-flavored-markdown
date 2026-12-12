package traqruntime

import (
	"context"
	_ "embed"

	"github.com/traPtitech/traq-flavored-markdown/packages/sdk/go"
)

// bundledWasm is synchronized with the runtime build before each release.
//
//go:embed parser.wasm
var bundledWasm []byte

// NewBundledRuntime creates a runtime from the Wasm shipped with this Go module.
func NewBundledRuntime(ctx context.Context, payloads markdown.PayloadFactory) (*Runtime, error) {
	return NewRuntime(ctx, bundledWasm, payloads)
}
