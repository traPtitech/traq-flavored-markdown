package wasm

import (
	"bytes"
	"context"
	"encoding/json"
	"maps"

	"github.com/tetratelabs/wazero"
	"github.com/tetratelabs/wazero/api"
	"github.com/traPtitech/traq-flavored-markdown/packages/core/go/contract"
)

type Operation struct {
	Name          string
	Export        string
	Input         string
	Params        []string
	Result        string
	Configuration bool
}

// OperationName returns the SDK name used for diagnostics.
func (o Operation) OperationName() string {
	if o.Name != "" {
		return o.Name
	}

	return o.Export
}

type Signature struct {
	Params  []string
	Results []string
}

type Artifact struct {
	ContractID  string
	InputBytes  int
	SourceBytes int
	OutputBytes int
	MemoryPages uint32
	Exports     map[string]Signature
	DecodeError func(json.RawMessage) (*Error, error)
	Negotiate   func([]byte) (NegotiatedContract, error)
}

type NegotiatedContract struct {
	ContractID string
	Extensions map[string]Signature
	Limits     *MessageLimits
}

type MessageLimits struct {
	InputBytes  int
	SourceBytes int
	OutputBytes int
}

func resolveArtifact(ctx context.Context, rt wazero.Runtime, compiled wazero.CompiledModule, artifact Artifact) (Artifact, error) {
	if err := validateExports(compiled, artifact.Exports); err != nil {
		return Artifact{}, err
	}

	if artifact.Negotiate == nil {
		return artifact, nil
	}

	metadata, err := readMetadata(ctx, rt, compiled, artifact.OutputBytes)
	if err != nil {
		return Artifact{}, err
	}

	selected, err := artifact.Negotiate(metadata)
	if err != nil {
		return Artifact{}, err
	}

	if selected.ContractID == "" {
		return Artifact{}, failure(ErrorCodeContractMismatch, "missing runtime contract ID")
	}

	if artifact.ContractID != "" && selected.ContractID != artifact.ContractID {
		return Artifact{}, failure(ErrorCodeContractMismatch, "Wasm contract does not match the runtime bindings")
	}

	if limits := selected.Limits; limits != nil {
		if limits.InputBytes <= 0 || limits.SourceBytes <= 0 || limits.OutputBytes <= 0 {
			return Artifact{}, failure(ErrorCodeContractMismatch, "invalid runtime message limits")
		}

		artifact.InputBytes = min(artifact.InputBytes, limits.InputBytes)
		artifact.OutputBytes = min(artifact.OutputBytes, limits.OutputBytes)
		if artifact.SourceBytes <= 0 {
			artifact.SourceBytes = limits.SourceBytes
		} else {
			artifact.SourceBytes = min(artifact.SourceBytes, limits.SourceBytes)
		}
	}

	if err := validateExports(compiled, selected.Extensions); err != nil {
		return Artifact{}, err
	}

	artifact.ContractID = selected.ContractID
	artifact.Exports = maps.Clone(artifact.Exports)
	maps.Copy(artifact.Exports, selected.Extensions)
	artifact.Negotiate = nil

	return artifact, nil
}

func readMetadata(ctx context.Context, rt wazero.Runtime, compiled wazero.CompiledModule, limit int) (_ []byte, err error) {
	module, err := rt.InstantiateModule(ctx, compiled, wazero.NewModuleConfig().WithName(""))
	if err != nil {
		return nil, err
	}

	defer func() { err = withCloseError(err, module.Close(context.Background())) }()

	pointer, err := invoke(ctx, module, "contract_ptr")
	if err != nil {
		return nil, err
	}

	length, err := invoke(ctx, module, "contract_len")
	if err != nil {
		return nil, err
	}

	if length == 0 || uint64(length) > uint64(limit) {
		return nil, failure(ErrorCodeContractMismatch, "invalid Wasm contract length")
	}

	raw, ok := module.Memory().Read(pointer, length)
	if !ok || contract.ValidateJSON(raw) != nil {
		return nil, failure(ErrorCodeContractMismatch, "invalid Wasm contract")
	}

	return bytes.Clone(raw), nil
}

func validateExports(compiled wazero.CompiledModule, signatures map[string]Signature) error {
	if compiled.ExportedMemories()["memory"] == nil {
		return failure(ErrorCodeContractMismatch, "missing Wasm memory")
	}

	for name, signature := range signatures {
		function := compiled.ExportedFunctions()[name]
		if function == nil || !matches(function.ParamTypes(), signature.Params) || !matches(function.ResultTypes(), signature.Results) {
			return failure(ErrorCodeContractMismatch, "invalid Wasm export signature: "+name)
		}
	}

	return nil
}

func matches(actual []api.ValueType, expected []string) bool {
	if len(actual) != len(expected) {
		return false
	}

	for i, value := range expected {
		if value != "i32" || actual[i] != api.ValueTypeI32 {
			return false
		}
	}

	return true
}
