// Package wasm implements the generated Markdown Wasm ABI, independent of presets.
package wasm

import (
	"context"
	"errors"
	"sync"

	"github.com/tetratelabs/wazero"
)

type Runtime struct {
	runtime  wazero.Runtime
	compiled wazero.CompiledModule
	artifact Artifact
	mu       sync.RWMutex
	Scope    Scope
}

func NewRuntime(ctx context.Context, wasm []byte, artifact Artifact) (result *Runtime, err error) {
	defer func() { err = WithOperation(err, "") }()

	if err := ctx.Err(); err != nil {
		return nil, err
	}

	if (artifact.ContractID == "" && artifact.Negotiate == nil) || artifact.InputBytes <= 0 || artifact.OutputBytes <= 0 || artifact.MemoryPages == 0 || len(artifact.Exports) == 0 {
		return nil, failure(ErrorCodeContractMismatch, "incomplete artifact descriptor")
	}

	rt := wazero.NewRuntimeWithConfig(ctx, wazero.NewRuntimeConfig().WithMemoryLimitPages(artifact.MemoryPages).WithCloseOnContextDone(true))
	compiled, err := rt.CompileModule(ctx, wasm)
	if err != nil {
		if ctx.Err() != nil {
			err = ctx.Err()
		}

		return nil, withCloseError(err, rt.Close(context.Background()))
	}

	artifact, err = resolveArtifact(ctx, rt, compiled, artifact)
	if err != nil {
		return nil, withCloseError(err, rt.Close(context.Background()))
	}

	return &Runtime{runtime: rt, compiled: compiled, artifact: artifact}, nil
}

// CheckOpen checks the lifetime of host-only plans without opening a module.
func (r *Runtime) CheckOpen(ctx context.Context) error {
	if r == nil {
		return failure(ErrorCodeDisposed, "Wasm runtime is closed")
	}

	r.mu.RLock()
	defer r.mu.RUnlock()

	if r.runtime == nil {
		return failure(ErrorCodeDisposed, "Wasm runtime is closed")
	}

	return ctx.Err()
}

// Close waits for active calls and releases all modules and compiled code.
func (r *Runtime) Close() error {
	if r == nil {
		return nil
	}

	r.mu.Lock()
	defer r.mu.Unlock()

	if r.runtime == nil {
		return nil
	}

	// The write lock excludes all module access. Taking an instance gate here
	// would deadlock with a caller waiting for the runtime read lock.
	r.Scope.close()
	rt := r.runtime
	r.runtime = nil
	r.compiled = nil
	return rt.Close(context.Background())
}

func withCloseError(err, closeErr error) error {
	if closeErr == nil {
		return err
	}

	return errors.Join(err, closeErr)
}
