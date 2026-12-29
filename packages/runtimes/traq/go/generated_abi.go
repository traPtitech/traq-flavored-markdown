// Code generated from the Rust processing ABI. DO NOT EDIT.

package traqruntime

import (
	binding "github.com/traPtitech/traq-flavored-markdown/packages/sdk/go/spi"
)

const inputBytes = 1048576

const maxOriginBytes = 2048

const wasmContractID = "e160f0345b1e62f0ebdbd78dbcec027a59b80f031e39c5a1dc0cd0f9b66e3a82"

var operationConfigureProcessor = binding.Operation{Name: "configureProcessor", Export: "configure_processor", Input: "json", Params: []string{}, Result: "configuration", Configuration: true}

var operationDropParser = binding.Operation{Name: "dropParser", Export: "drop_parser", Input: "text", Params: []string{"i32"}, Result: "configuration", Configuration: true}

var operationParsePrepared = binding.Operation{Name: "parsePrepared", Export: "parse_prepared", Input: "text", Params: []string{"i32", "i32"}, Result: "processing", Configuration: false}

var operationPrepareParser = binding.Operation{Name: "prepareParser", Export: "prepare_parser", Input: "json", Params: []string{"i32"}, Result: "configuration", Configuration: true}

var operationProcess = binding.Operation{Name: "process", Export: "process", Input: "document", Params: []string{}, Result: "processing", Configuration: false}

const processingExtensionName = "traq.processing"

const processingExtensionID = "b7dd947e1f9bb44c6eb0b3bf81b4ae6da7f9dbe0f124fbc535a83015837be907"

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
