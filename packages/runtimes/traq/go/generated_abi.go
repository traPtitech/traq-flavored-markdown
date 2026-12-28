// Code generated from the Rust processing ABI. DO NOT EDIT.

package traqruntime

import (
	binding "github.com/traPtitech/traq-flavored-markdown/packages/sdk/go/spi"
)

const inputBytes = 1048576

const maxOriginBytes = 2048

const wasmContractID = "e6552ec7a04c2191e9b60a40d9cd3e957066f051cebeba754cb214ecb5727323"

var operationConfigureProcessor = binding.Operation{Name: "configureProcessor", Export: "configure_processor", Input: "json", Params: []string{}, Result: "configuration", Configuration: true}

var operationDropParser = binding.Operation{Name: "dropParser", Export: "drop_parser", Input: "text", Params: []string{"i32"}, Result: "configuration", Configuration: true}

var operationParsePrepared = binding.Operation{Name: "parsePrepared", Export: "parse_prepared", Input: "text", Params: []string{"i32", "i32"}, Result: "processing", Configuration: false}

var operationPrepareParser = binding.Operation{Name: "prepareParser", Export: "prepare_parser", Input: "json", Params: []string{"i32"}, Result: "configuration", Configuration: true}

var operationProcess = binding.Operation{Name: "process", Export: "process", Input: "document", Params: []string{}, Result: "processing", Configuration: false}

const processingExtensionName = "traq.processing"

const processingExtensionID = "1730f73fdc9123a865102c5d8333c59d2a993658b34637c324f624bde0c6fb20"

// ProcessingExtension describes the Wasm contract for traQ processing.

func ProcessingExtension() binding.WasmExtension {
	return binding.WasmExtension{
		Name: processingExtensionName,
		ID:   processingExtensionID,
		Exports: map[string]binding.Signature{
			"configure_processor": {Params: []string{}, Results: []string{"i32"}},
			"drop_parser":         {Params: []string{"i32"}, Results: []string{"i32"}},
			"parse_prepared":      {Params: []string{"i32", "i32"}, Results: []string{"i32"}},
			"prepare_parser":      {Params: []string{"i32"}, Results: []string{"i32"}},
			"process":             {Params: []string{}, Results: []string{"i32"}},
		},
	}
}
