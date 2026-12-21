package wasm

import "testing"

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
