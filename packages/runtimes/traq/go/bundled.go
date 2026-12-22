package traqruntime

import (
	"context"
	_ "embed"

	"github.com/traPtitech/traq-flavored-markdown/packages/profiles/traq/go"
	"github.com/traPtitech/traq-flavored-markdown/packages/sdk/go"
	"github.com/traPtitech/traq-flavored-markdown/packages/sdk/go/spi"
)

// bundledWasm is synchronized with the runtime build before each release.
//
//go:embed parser.wasm
var bundledWasm []byte

// NewRuntime opens the bundled Wasm with the traQ profile's payload factory.
func NewRuntime(ctx context.Context) (*Runtime, error) {
	return NewRuntimeFromWasm(ctx, bundledWasm)
}

// NewRuntimeFromWasm opens a supplied Wasm artifact with the traQ payload factory.
func NewRuntimeFromWasm(ctx context.Context, data []byte) (*Runtime, error) {
	options := traqprofile.RuntimeOptions()
	options.ExpectedContractID = wasmContractID
	options.Extensions = []spi.WasmExtension{ProcessingExtension()}
	runtime, err := markdown.NewRuntime(ctx, data, options)
	if err != nil {
		return nil, err
	}

	return AttachProcessing(runtime), nil
}
