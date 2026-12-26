// Code generated from the Rust processing ABI. DO NOT EDIT.

package traqruntime

import (
	binding "github.com/traPtitech/traq-flavored-markdown/packages/sdk/go/spi"
)

const inputBytes = 1048576

const maxOriginBytes = 2048

const wasmContractID = "7b9835270f963bbc713e94ec649b4c6a6494021bc1800d1a5cd9b13c8f3aa735"

var operationConfigureExtractor = binding.Operation{Name: "configureExtractor", Export: "configure_extractor", Input: "json", Params: []string{}, Result: "configuration", Configuration: true}

var operationConfigureRenderer = binding.Operation{Name: "configureRenderer", Export: "configure_renderer", Input: "json", Params: []string{}, Result: "configuration", Configuration: true}

var operationDropParser = binding.Operation{Name: "dropParser", Export: "drop_parser", Input: "text", Params: []string{"i32"}, Result: "configuration", Configuration: true}

var operationExtract = binding.Operation{Name: "extract", Export: "extract", Input: "document", Params: []string{}, Result: "extraction", Configuration: false}

var operationParsePrepared = binding.Operation{Name: "parsePrepared", Export: "parse_prepared", Input: "text", Params: []string{"i32", "i32"}, Result: "processing", Configuration: false}

var operationPrepareParser = binding.Operation{Name: "prepareParser", Export: "prepare_parser", Input: "json", Params: []string{"i32"}, Result: "configuration", Configuration: true}

var operationProjectDocument = binding.Operation{Name: "projectDocument", Export: "project_document", Input: "json", Params: []string{"i32"}, Result: "processing", Configuration: false}

var operationRender = binding.Operation{Name: "render", Export: "render", Input: "document", Params: []string{}, Result: "text", Configuration: false}

const processingExtensionName = "traq.processing"

const processingExtensionID = "e71f6a09346da7b794e9a26741c024100e4b1cc6e70e8bc0395a0648639a0de3"

// ProcessingExtension describes the Wasm contract for traQ processing.

func ProcessingExtension() binding.WasmExtension {
	return binding.WasmExtension{
		Name: processingExtensionName,
		ID:   processingExtensionID,
		Exports: map[string]binding.Signature{
			"configure_extractor": {Params: []string{}, Results: []string{"i32"}},
			"configure_renderer":  {Params: []string{}, Results: []string{"i32"}},
			"drop_parser":         {Params: []string{"i32"}, Results: []string{"i32"}},
			"extract":             {Params: []string{}, Results: []string{"i32"}},
			"parse_prepared":      {Params: []string{"i32", "i32"}, Results: []string{"i32"}},
			"prepare_parser":      {Params: []string{"i32"}, Results: []string{"i32"}},
			"project_document":    {Params: []string{"i32"}, Results: []string{"i32"}},
			"render":              {Params: []string{}, Results: []string{"i32"}},
		},
	}
}
