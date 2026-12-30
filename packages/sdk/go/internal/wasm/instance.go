package wasm

import (
	"context"

	"github.com/tetratelabs/wazero"
	"github.com/tetratelabs/wazero/api"
)

// Instance serializes execution and validation. Canceled executions can be retried.
type Instance struct {
	runtime      *Runtime
	configure    Operation
	config       string
	module       api.Module
	gate         chan struct{}
	closed       bool
	lastParserID uint32
	parent       *registration
	Scope        Scope
}

// NewInstance creates and configures an execution session.
func (r *Runtime) NewInstance(ctx context.Context, operation Operation, config string) (*Instance, error) {
	return r.newInstance(ctx, operation, config, true)
}

func (r *Runtime) newInstance(ctx context.Context, operation Operation, config string, eager bool) (result *Instance, err error) {
	defer func() { err = WithOperation(err, operation.OperationName()) }()

	if r == nil {
		return nil, failure(ErrorCodeDisposed, "Wasm runtime is closed")
	}

	r.mu.RLock()
	defer r.mu.RUnlock()

	if r.runtime == nil {
		return nil, failure(ErrorCodeDisposed, "Wasm runtime is closed")
	}

	if err := ctx.Err(); err != nil {
		return nil, err
	}

	if !operation.Configuration {
		return nil, failure("invalid_request", "instance requires a configuration operation")
	}

	if len(config) > r.artifact.InputBytes {
		return nil, ResourceLimit("input_bytes", r.artifact.InputBytes, uint64(len(config)))
	}

	instance := &Instance{runtime: r, configure: operation, config: config, gate: make(chan struct{}, 1)}
	if eager {
		if err := instance.open(ctx); err != nil {
			return nil, err
		}
	}

	instance.parent, err = r.Scope.attach(instance.detach)
	if err != nil {
		return nil, withCloseError(err, instance.closeModule())
	}

	return instance, nil
}

func (i *Instance) open(ctx context.Context) error {
	r := i.runtime
	module, err := r.runtime.InstantiateModule(ctx, r.compiled, wazero.NewModuleConfig().WithName(""))
	if err != nil {
		if ctx.Err() != nil {
			return ctx.Err()
		}

		return err
	}

	i.module = module

	if _, err := i.call(ctx, i.configure, i.config); err != nil {
		return withCloseError(err, i.closeModule())
	}

	return nil
}

// Close waits for the current call and releases this session.
func (i *Instance) Close() error {
	if i == nil || i.gate == nil {
		return nil
	}

	i.gate <- struct{}{}
	defer func() { <-i.gate }()

	if i.runtime != nil {
		i.runtime.mu.RLock()
		defer i.runtime.mu.RUnlock()
	}

	if i.closed {
		return nil
	}

	err := i.closeModule()
	i.detach()
	return err
}

// The caller owns the instance gate and runtime read lock, or the runtime write lock.
func (i *Instance) detach() {
	i.closed = true
	i.module = nil
	i.config = ""
	i.Scope.close()
	i.parent.unlink()
	i.parent = nil
}

func (i *Instance) closeModule() error {
	if i.module == nil {
		return nil
	}

	module := i.module
	i.module = nil
	return module.Close(context.Background())
}

func (i *Instance) Owner() *Runtime { return i.runtime }

// CheckOpen reports whether the session can accept another call.
func (i *Instance) CheckOpen(ctx context.Context) error {
	if err := i.lockOpen(ctx); err != nil {
		return err
	}

	i.unlock()
	return nil
}
