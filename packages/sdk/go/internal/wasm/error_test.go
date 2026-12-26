package wasm

import (
	"context"
	"encoding/json"
	"errors"
	"math"
	"slices"
	"testing"

	"github.com/traPtitech/traq-flavored-markdown/packages/core/go/ast"
)

func TestHostErrorsRetainCausesAndOperations(t *testing.T) {
	cause := &ast.ValidationError{
		Path: "$.children", NodePath: []uint32{2, 0}, Message: "invalid children",
		Resource: "nodes", Limit: new(uint32(0)), Actual: new(uint32(1)),
	}
	wrapped := WithOperation(DocumentError(cause), "extract")
	var validation *ast.ValidationError
	var detail *Error

	if !errors.Is(wrapped, cause) || !errors.As(wrapped, &validation) || !errors.As(wrapped, &detail) || detail.Operation != "extract" || detail.Code != "resource_limit" {
		t.Fatal(wrapped)
	}

	if detail.Path != cause.Path || !slices.Equal(detail.NodePath, cause.NodePath) {
		t.Fatalf("missing document location: %#v", detail)
	}

	changed := WithOperation(wrapped, "render")
	if detail.Operation != "extract" || !errors.Is(changed, wrapped) {
		t.Fatal("operation annotation mutated its cause")
	}

	raw, err := json.Marshal(detail)
	if err != nil {
		t.Fatal(err)
	}

	var fields map[string]any
	if err := json.Unmarshal(raw, &fields); err != nil {
		t.Fatal(err)
	}

	if fields["Operation"] != nil || fields["Cause"] != nil {
		t.Fatal("host context escaped to wire JSON")
	}

	if fields["limit"] != float64(0) || fields["actual"] != float64(1) {
		t.Fatalf("lost limit details: %s", raw)
	}
}

func TestUnrepresentableHostMeasurementsDoNotWrap(t *testing.T) {
	detail := ResourceLimit("input_bytes", 17, math.MaxUint32+1)
	if detail.Actual != nil || detail.Limit == nil || *detail.Limit != 17 {
		t.Fatalf("unexpected diagnostic: %#v", detail)
	}
}

func TestCanceledConstructionAndCallsShareErrorContext(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	_, compile := NewRuntime(ctx, nil, Artifact{})
	runtime, err := NewRuntime(context.Background(), faultyModule(false, false), transportArtifact())
	if err != nil {
		t.Fatal(err)
	}

	defer runtime.Close()
	_, configure := runtime.NewInstance(ctx, Operation{Export: "configure"}, "")
	instance := &Instance{gate: make(chan struct{}, 1)}
	_, call := instance.Call(ctx, Operation{Export: "parse"}, "")

	for operation, err := range map[string]error{"": compile, "configure": configure, "parse": call} {
		var detail *Error
		if !errors.Is(err, context.Canceled) || !errors.As(err, &detail) || detail.Operation != operation || detail.Code != ErrorCodeCanceled {
			t.Fatalf("%s: %v", operation, err)
		}
	}
}
