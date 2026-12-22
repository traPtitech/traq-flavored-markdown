// Code generated from the Rust processing ABI. DO NOT EDIT.

package traqruntime

import (
	binding "github.com/traPtitech/traq-flavored-markdown/packages/sdk/go/spi"
)

const inputBytes = 1048576

const wasmContractID = "2209c616c5c6fce13c2837b4b090dfb656ec1eafe7e8dc26cd20d5be99e095fe"

var operationConfigureExtractor = binding.Operation{Name: "configureExtractor", Export: "configure_extractor", Input: "json", Params: []string{}, Result: "configuration", Configuration: true}

var operationConfigureRenderer = binding.Operation{Name: "configureRenderer", Export: "configure_renderer", Input: "json", Params: []string{}, Result: "configuration", Configuration: true}

var operationExtract = binding.Operation{Name: "extract", Export: "extract", Input: "document", Params: []string{}, Result: "extraction", Configuration: false}

var operationProjectDocument = binding.Operation{Name: "projectDocument", Export: "project_document", Input: "json", Params: []string{"i32"}, Result: "processing", Configuration: false}

var operationRender = binding.Operation{Name: "render", Export: "render", Input: "document", Params: []string{}, Result: "text", Configuration: false}

const processingExtensionName = "traq.processing"

const processingExtensionID = "0d40d59627f53146d78028d982a4b2c50198e2f16ea732a367c34290c3361fca"

// ProcessingExtension describes the Wasm contract for traQ processing.

func ProcessingExtension() binding.WasmExtension {
	return binding.WasmExtension{
		Name: processingExtensionName,
		ID:   processingExtensionID,
		Exports: map[string]binding.Signature{
			"configure_extractor": {Params: []string{}, Results: []string{"i32"}},
			"configure_renderer":  {Params: []string{}, Results: []string{"i32"}},
			"extract":             {Params: []string{}, Results: []string{"i32"}},
			"project_document":    {Params: []string{"i32"}, Results: []string{"i32"}},
			"render":              {Params: []string{}, Results: []string{"i32"}},
		},
	}
}
