// Code generated from the Rust ABI contract and SDK host limits. DO NOT EDIT.

package markdown

import binding "github.com/traPtitech/traq-flavored-markdown/packages/sdk/go/internal/wasm"

const protocolID = "9ed38ec7d6c1bcd7abeea2d4557cc98c3b7f4eac0d57f4b5bc2994cac833895b"
const (
	parseDocumentMode  uint64 = 0
	parseInlineMode    uint64 = 1
	maxMessageBytes           = 1048576
	maxWasmMemoryPages        = 512
	wasmPageBytes             = 65536
)

var operationConfigureGrammar = binding.Operation{Name: "configureGrammar", Export: "configure_grammar", Input: "json", Params: []string{}, Result: "configuration", Configuration: true}
var operationParse = binding.Operation{Name: "parse", Export: "parse", Input: "text", Params: []string{"i32"}, Result: "document", Configuration: false}
var operationParseWithSyntax = binding.Operation{Name: "parseWithSyntax", Export: "parse_with_syntax", Input: "text", Params: []string{"i32"}, Result: "syntax", Configuration: false}

var abiExports = map[string]binding.Signature{
	"configure_grammar": {Params: []string{}, Results: []string{"i32"}},
	"contract_len":      {Params: []string{}, Results: []string{"i32"}},
	"contract_ptr":      {Params: []string{}, Results: []string{"i32"}},
	"input_ptr":         {Params: []string{"i32"}, Results: []string{"i32"}},
	"output_ptr":        {Params: []string{}, Results: []string{"i32"}},
	"parse":             {Params: []string{"i32"}, Results: []string{"i32"}},
	"parse_with_syntax": {Params: []string{"i32"}, Results: []string{"i32"}},
}
