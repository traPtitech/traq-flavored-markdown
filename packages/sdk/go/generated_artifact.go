// Code generated from the Rust ABI contract. DO NOT EDIT.

package markdown

import "github.com/traPtitech/traq-flavored-markdown/packages/core/go/binding"
import "github.com/traPtitech/traq-flavored-markdown/packages/core/go/ast"

const contractID = "f2a459ddb995bae4dfe74d6c3aa27ccaad92347fbe586ae0ee1451290d9f00b2"
const sourceFingerprint = "94613cce300e8076"
const inputBytes = 1048576
const outputBytes = 1048576
const memoryPages = 512

var documentLimits = ast.Limits{SourceBytes: 65536, PayloadBytes: 8388608, Nodes: 16384, Depth: 64}
var operationConfigure = binding.Operation{Name: "configure", Export: "configure", Input: "text", Params: []string{}, Result: "configuration", Configuration: true}
var operationConfigureExtractor = binding.Operation{Name: "configureExtractor", Export: "configure_extractor", Input: "json", Params: []string{}, Result: "configuration", Configuration: true}
var operationConfigureProcessor = binding.Operation{Name: "configureProcessor", Export: "configure_processor", Input: "json", Params: []string{}, Result: "configuration", Configuration: true}
var operationConfigureRenderer = binding.Operation{Name: "configureRenderer", Export: "configure_renderer", Input: "json", Params: []string{}, Result: "configuration", Configuration: true}
var operationExtract = binding.Operation{Name: "extract", Export: "extract", Input: "json", Params: []string{}, Result: "extraction", Configuration: false}
var operationParse = binding.Operation{Name: "parse", Export: "parse", Input: "text", Params: []string{"i32"}, Result: "document", Configuration: false}
var operationParseWithSyntax = binding.Operation{Name: "parseWithSyntax", Export: "parse_with_syntax", Input: "text", Params: []string{"i32"}, Result: "syntax", Configuration: false}
var operationProcess = binding.Operation{Name: "process", Export: "process", Input: "text", Params: []string{"i32"}, Result: "processing", Configuration: false}
var operationRender = binding.Operation{Name: "render", Export: "render", Input: "json", Params: []string{}, Result: "text", Configuration: false}

var abiExports = map[string]binding.Signature{
	"configure":           {Params: []string{}, Results: []string{"i32"}},
	"configure_extractor": {Params: []string{}, Results: []string{"i32"}},
	"configure_processor": {Params: []string{}, Results: []string{"i32"}},
	"configure_renderer":  {Params: []string{}, Results: []string{"i32"}},
	"contract_len":        {Params: []string{}, Results: []string{"i32"}},
	"contract_ptr":        {Params: []string{}, Results: []string{"i32"}},
	"extract":             {Params: []string{}, Results: []string{"i32"}},
	"input_ptr":           {Params: []string{"i32"}, Results: []string{"i32"}},
	"output_ptr":          {Params: []string{}, Results: []string{"i32"}},
	"parse":               {Params: []string{"i32"}, Results: []string{"i32"}},
	"parse_with_syntax":   {Params: []string{"i32"}, Results: []string{"i32"}},
	"process":             {Params: []string{"i32"}, Results: []string{"i32"}},
	"render":              {Params: []string{}, Results: []string{"i32"}},
}
