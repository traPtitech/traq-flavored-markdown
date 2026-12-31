package markdown

import (
	"context"
	"slices"

	binding "github.com/traPtitech/traq-flavored-markdown/packages/sdk/go/internal/wasm"
	"github.com/traPtitech/traq-flavored-markdown/packages/sdk/go/spi"
)

// Negotiation finishes before the runtime shares the registry with parsers.
type negotiatedExtensions map[string]negotiatedExtension

type negotiatedExtension struct {
	id      string
	exports map[string]struct{}
}

func extensionRegistry(extensions []spi.WasmExtension) (map[string]spi.WasmExtension, error) {
	registry := make(map[string]spi.WasmExtension, len(extensions))

	for _, extension := range extensions {
		if _, duplicate := registry[extension.Name]; duplicate || extension.Name == "" || extension.ID == "" {
			return nil, &Error{Code: ErrorCodeInvalidRequest, Message: "invalid or duplicate Wasm extension: " + extension.Name}
		}

		registry[extension.Name] = extension
	}

	return registry, nil
}

func (r *Runtime) selectExtensions(contractID string, advertised map[string]string, requested map[string]spi.WasmExtension) (binding.NegotiatedContract, error) {
	selected := binding.NegotiatedContract{ContractID: contractID, Extensions: make(map[string]binding.Signature)}

	extensions := make(negotiatedExtensions)

	for name, id := range advertised {
		if name == "" || id == "" {
			return binding.NegotiatedContract{}, &Error{Code: ErrorCodeContractMismatch, Message: "invalid Wasm extension metadata"}
		}

		extension, ok := requested[name]
		if !ok || id != extension.ID {
			continue
		}

		exports := make(map[string]struct{}, len(extension.Exports))

		for exportName, signature := range extension.Exports {
			_, base := abiExports[exportName]
			_, duplicate := selected.Extensions[exportName]

			if base || duplicate || !slices.Equal(signature.Results, []string{"i32"}) ||
				slices.ContainsFunc(signature.Params, func(param string) bool { return param != "i32" }) {
				return binding.NegotiatedContract{}, &Error{Code: ErrorCodeContractMismatch, Message: "invalid Wasm export: " + exportName}
			}

			signature.Params = slices.Clone(signature.Params)
			signature.Results = slices.Clone(signature.Results)
			exports[exportName] = struct{}{}
			selected.Extensions[exportName] = signature
		}

		extensions[name] = negotiatedExtension{id: id, exports: exports}
	}

	r.extensions = extensions
	return selected, nil
}

func (extensions negotiatedExtensions) lookup(extension spi.WasmExtension) (negotiatedExtension, bool) {
	registered, ok := extensions[extension.Name]
	return registered, ok && registered.id == extension.ID
}

func (extensions negotiatedExtensions) exportsFor(extension spi.WasmExtension, name string) (map[string]struct{}, error) {
	registered, ok := extensions.lookup(extension)
	if !ok {
		return nil, &Error{Code: ErrorCodeContractMismatch, Message: "Wasm extension is unavailable: " + extension.Name}
	}

	if _, ok := registered.exports[name]; !ok {
		return nil, &Error{Code: ErrorCodeInvalidRequest, Message: "Wasm export is outside the extension contract: " + name}
	}

	return registered.exports, nil
}

// OpenExtension retains a validated configuration until the first standalone call.
func (r *Runtime) OpenExtension(ctx context.Context, extension spi.WasmExtension, operation spi.Operation, options any) (session *spi.WasmSession, err error) {
	defer func() { err = binding.WithOperation(err, operation.OperationName()) }()

	codec, err := r.documentCodec()
	if err != nil {
		return nil, err
	}

	exports, err := r.extensions.exportsFor(extension, operation.Export)
	if err != nil {
		return nil, err
	}

	config, err := marshalConfig(options)
	if err != nil {
		return nil, err
	}
	return r.runtime.PrepareExtension(ctx, codec.layout, exports, operation, config)
}
