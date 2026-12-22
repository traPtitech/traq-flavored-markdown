// Code generated from the Rust processing ABI. DO NOT EDIT.

package traqruntime

import (
	binding "github.com/traPtitech/traq-flavored-markdown/packages/sdk/go/spi"
)

const inputBytes = 1048576

const wasmContractID = "5ac663962a6ee1392a0c67bddb4b9ba49fd9b4a6104816c15ec02765f2bb55e3"

var operationConfigureExtractor = binding.Operation{Name: "configureExtractor", Export: "configure_extractor", Input: "json", Params: []string{}, Result: "configuration", Configuration: true}

var operationConfigureRenderer = binding.Operation{Name: "configureRenderer", Export: "configure_renderer", Input: "json", Params: []string{}, Result: "configuration", Configuration: true}

var operationExtract = binding.Operation{Name: "extract", Export: "extract", Input: "document", Params: []string{}, Result: "extraction", Configuration: false}

var operationProjectDocument = binding.Operation{Name: "projectDocument", Export: "project_document", Input: "json", Params: []string{"i32"}, Result: "processing", Configuration: false}

var operationRender = binding.Operation{Name: "render", Export: "render", Input: "document", Params: []string{}, Result: "text", Configuration: false}

const processingExtensionName = "traq.processing"

const processingExtensionID = "3cac7786aa7a0c4b94d8f7d8972bbf610a51601ecc46430fab22783a59f75540"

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
