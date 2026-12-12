// Code generated from the Rust processing ABI. DO NOT EDIT.

package traqruntime

import (
	"github.com/traPtitech/traq-flavored-markdown/packages/core/go/binding"
	"github.com/traPtitech/traq-flavored-markdown/packages/sdk/go"
)

const inputBytes = 1048576

var operationConfigureExtractor = binding.Operation{Name: "configureExtractor", Export: "configure_extractor", Input: "json", Params: []string{}, Result: "configuration", Configuration: true}

var operationConfigureProcessor = binding.Operation{Name: "configureProcessor", Export: "configure_processor", Input: "json", Params: []string{}, Result: "configuration", Configuration: true}

var operationConfigureRenderer = binding.Operation{Name: "configureRenderer", Export: "configure_renderer", Input: "json", Params: []string{}, Result: "configuration", Configuration: true}

var operationExtract = binding.Operation{Name: "extract", Export: "extract", Input: "json", Params: []string{}, Result: "extraction", Configuration: false}

var operationProcess = binding.Operation{Name: "process", Export: "process", Input: "text", Params: []string{"i32"}, Result: "processing", Configuration: false}

var operationRender = binding.Operation{Name: "render", Export: "render", Input: "json", Params: []string{}, Result: "text", Configuration: false}

const processingExtensionName = "traq.processing"

const processingExtensionID = "b776fd867ffdb459d9b1ede7ed7c458aae5d8738d1c4018f81fd03512f59f2d8"

// ProcessingExtension describes the Wasm contract for traQ processing.

func ProcessingExtension() markdown.WasmExtension {
	return markdown.WasmExtension{
		Name: processingExtensionName,
		ID:   processingExtensionID,
		Exports: map[string]binding.Signature{
			"configure_extractor": {Params: []string{}, Results: []string{"i32"}},
			"configure_processor": {Params: []string{}, Results: []string{"i32"}},
			"configure_renderer":  {Params: []string{}, Results: []string{"i32"}},
			"extract":             {Params: []string{}, Results: []string{"i32"}},
			"process":             {Params: []string{"i32"}, Results: []string{"i32"}},
			"render":              {Params: []string{}, Results: []string{"i32"}},
		},
	}
}
