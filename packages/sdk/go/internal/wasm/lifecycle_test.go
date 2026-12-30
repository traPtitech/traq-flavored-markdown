package wasm

import (
	"context"
	"errors"
	"sync"
	"testing"
)

func TestRuntimeCloseDetachesLiveAndDeferredInstances(t *testing.T) {
	ctx := t.Context()
	rt, err := NewRuntime(ctx, faultyModule(false, true), transportArtifact())
	if err != nil {
		t.Fatal(err)
	}

	configure := Operation{Export: "configure", Configuration: true}
	active, err := rt.NewInstance(ctx, configure, "preset")
	if err != nil {
		t.Fatal(err)
	}

	deferred, err := rt.PrepareExtension(ctx, nil, nil, configure, "other")
	if err != nil {
		t.Fatal(err)
	}

	module := active.module
	if err := rt.Close(); err != nil {
		t.Fatal(err)
	}

	if !module.IsClosed() || rt.runtime != nil || rt.compiled != nil {
		t.Fatal("closed runtime retained its Wasm resources")
	}

	for _, instance := range []*Instance{active, deferred.instance} {
		if instance.module != nil || instance.config != "" || instance.parent != nil || !instance.closed {
			t.Fatal("closed instance retained its session")
		}

		if err := instance.Close(); err != nil {
			t.Fatal(err)
		}
	}
}

func TestConcurrentRuntimeAndInstanceShutdown(t *testing.T) {
	ctx := t.Context()
	rt, err := NewRuntime(ctx, faultyModule(false, true), transportArtifact())
	if err != nil {
		t.Fatal(err)
	}

	configure := Operation{Export: "configure", Configuration: true}
	instance, err := rt.NewInstance(ctx, configure, "preset")
	if err != nil {
		t.Fatal(err)
	}

	var calls sync.WaitGroup
	start := make(chan struct{})

	for range 8 {
		calls.Go(func() {
			<-start
			var detail *Error
			if err := instance.CheckOpen(ctx); err != nil && (!errors.As(err, &detail) || detail.Code != ErrorCodeDisposed) {
				t.Error(err)
			}
		})

		for _, closeOwner := range []func() error{rt.Close, instance.Close} {
			calls.Go(func() {
				<-start
				if err := closeOwner(); err != nil {
					t.Error(err)
				}
			})
		}
	}

	close(start)
	calls.Wait()
	if instance.CheckOpen(ctx) == nil || rt.CheckOpen(ctx) == nil {
		t.Fatal("owner reopened during shutdown")
	}
}

func TestCanceledStandaloneDecodeDoesNotPublishResult(t *testing.T) {
	runtime, err := NewRuntime(t.Context(), faultyModule(false, true), transportArtifact())
	if err != nil {
		t.Fatal(err)
	}
	defer runtime.Close()

	configure := Operation{Export: "configure", Configuration: true}
	session, err := runtime.PrepareExtension(t.Context(), nil, map[string]struct{}{"parse": {}}, configure, "preset")
	if err != nil {
		t.Fatal(err)
	}

	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	operation := Operation{Export: "parse", Params: []string{"i32"}}
	result, err := CallExtension(ctx, session, operation, "test", func([]byte) (int, error) {
		cancel()
		return 1, nil
	}, 0)
	var detail *Error
	if result != 0 || !errors.Is(err, context.Canceled) || !errors.As(err, &detail) || detail.Code != ErrorCodeCanceled {
		t.Fatalf("canceled standalone result: %d, %v", result, err)
	}

	if err := session.CheckOpen(t.Context()); err != nil {
		t.Fatalf("session after canceled decoder: %v", err)
	}
}

func TestStandaloneSessionStartsOnDemand(t *testing.T) {
	ctx := t.Context()
	runtime, err := NewRuntime(ctx, faultyModule(false, true), transportArtifact())
	if err != nil {
		t.Fatal(err)
	}
	defer runtime.Close()

	configure := Operation{Export: "configure", Configuration: true}
	session, err := runtime.PrepareExtension(ctx, nil, map[string]struct{}{"parse": {}}, configure, "preset")
	if err != nil {
		t.Fatal(err)
	}

	if err := session.CheckOpen(ctx); err != nil || session.instance.module != nil {
		t.Fatalf("session acquired before standalone use: %v", err)
	}

	operation := Operation{Export: "parse", Params: []string{"i32"}}
	result, err := CallExtension(ctx, session, operation, "test", func(raw []byte) (string, error) {
		if session.instance.module == nil {
			t.Fatal("missing standalone instance")
		}

		// Closing from inside a decoder requires both the session and runtime locks to be released.
		if err := session.Close(); err != nil {
			return "", err
		}

		return string(raw), runtime.Close()
	}, 0)
	if err != nil || result != `{"contractId":"test"}` {
		t.Fatalf("reentrant decode: %q %v", result, err)
	}
}
