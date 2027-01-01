package markdown

import (
	"encoding/json"
	"math"

	"github.com/traPtitech/traq-flavored-markdown/packages/core/go/ast"
	binding "github.com/traPtitech/traq-flavored-markdown/packages/sdk/go/internal/wasm"
	"github.com/traPtitech/traq-flavored-markdown/packages/sdk/go/spi"
)

// Metadata names are case-sensitive. A missing optional field and an explicit null have different meanings.
type metadataFields map[string]json.RawMessage

func (fields metadataFields) text(name string) string {
	value, err := decodeJSON[string](fields[name])
	if err != nil {
		return ""
	}

	return value
}

func (fields metadataFields) positiveInt(name string) int {
	// Match Number.isSafeInteger in the TypeScript host, including exponent notation.
	const maxSafeInteger = 1<<53 - 1
	value, err := decodeJSON[float64](fields[name])
	if err != nil || value <= 0 || value > maxSafeInteger || value > math.MaxInt || math.Trunc(value) != value {
		return 0
	}

	return int(value)
}

func (fields metadataFields) sourceText() (ast.SourceTextLayout, error) {
	raw, present := fields["sourceText"]
	if !present {
		return ast.SourceTextLayout{}, nil
	}

	text, err := decodeJSON[metadataFields](raw)
	layout := ast.SourceTextLayout{Kind: text.text("kind"), Field: text.text("field")}
	if err != nil || layout.Kind == "" || layout.Field == "" {
		return ast.SourceTextLayout{}, &Error{Code: ErrorCodeContractMismatch, Message: "invalid TFMB source text binding", Cause: err}
	}

	return layout, nil
}

func (fields metadataFields) limits() (binding.MessageLimits, ast.Limits, error) {
	limits, err := decodeJSON[metadataFields](fields["limits"])
	document, documentErr := decodeJSON[metadataFields](limits["document"])
	memory := limits.positiveInt("memoryBytes")
	messages := binding.MessageLimits{InputBytes: limits.positiveInt("inputBytes"), OutputBytes: limits.positiveInt("outputBytes")}
	tree := ast.Limits{
		SourceBytes:  document.positiveInt("sourceBytes"),
		PayloadBytes: document.positiveInt("payloadBytes"),
		Nodes:        document.positiveInt("nodes"),
		Depth:        document.positiveInt("depth"),
	}

	if err != nil || documentErr != nil || messages.InputBytes == 0 || messages.OutputBytes == 0 ||
		memory == 0 || memory > maxWasmMemoryPages*wasmPageBytes || memory%wasmPageBytes != 0 ||
		tree.SourceBytes == 0 || tree.PayloadBytes == 0 || tree.Nodes == 0 || tree.Depth == 0 {
		return binding.MessageLimits{}, ast.Limits{}, &Error{Code: ErrorCodeContractMismatch, Message: "Invalid Wasm limits"}
	}

	return messages, tree, nil
}

func (r *Runtime) negotiate(raw []byte, requested map[string]spi.WasmExtension, codec *documentCodec) (binding.NegotiatedContract, error) {
	metadata, err := decodeJSON[metadataFields](raw)
	contractID := metadata.text("contractId")
	if err != nil || contractID == "" || metadata.text("protocolId") != protocolID {
		return binding.NegotiatedContract{}, &Error{Code: ErrorCodeContractMismatch, Message: "Wasm parser protocol does not match this SDK", Cause: err}
	}

	messages, document, err := metadata.limits()
	if err != nil {
		return binding.NegotiatedContract{}, err
	}

	catalog := metadata["catalog"]
	if _, err := decodeJSON[GrammarCatalog](catalog); err != nil {
		return binding.NegotiatedContract{}, &Error{Code: ErrorCodeContractMismatch, Message: "invalid Wasm grammar catalog", Cause: err}
	}

	sourceText, err := metadata.sourceText()
	if err != nil {
		return binding.NegotiatedContract{}, err
	}

	layout, err := ast.CompileLayout(metadata["layout"], ast.LayoutOptions{SourceText: sourceText, Limits: document})
	if err != nil {
		return binding.NegotiatedContract{}, &Error{Code: ErrorCodeContractMismatch, Message: "invalid TFMB layout", Cause: err}
	}

	var advertised map[string]string
	if extensions, present := metadata["extensions"]; present {
		if err := json.Unmarshal(extensions, &advertised); err != nil || advertised == nil {
			return binding.NegotiatedContract{}, &Error{Code: ErrorCodeContractMismatch, Message: "invalid Wasm extensions", Cause: err}
		}
	}

	selected, err := r.selectExtensions(contractID, advertised, requested)
	if err != nil {
		return binding.NegotiatedContract{}, err
	}

	codec.layout = layout
	r.catalog = catalog
	r.limits = layout.Limits()
	messages.SourceBytes = r.limits.SourceBytes
	selected.Limits = &messages

	return selected, nil
}
