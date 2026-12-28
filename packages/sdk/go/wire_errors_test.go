package markdown

import (
	"slices"
	"testing"
)

func TestWireLimitDiagnostics(t *testing.T) {
	detail, err := decodeWireError([]byte(`{"code":"resource_limit","message":"too many nodes","resource":"nodes","limit":0,"actual":0,"nodePath":[0,2],"path":"$.nodes[3]"}`))
	if err != nil {
		t.Fatal(err)
	}

	if detail.Code != ErrorCodeResourceLimit || detail.Resource != "nodes" || detail.Limit == nil || *detail.Limit != 0 ||
		detail.Actual == nil || *detail.Actual != 0 || detail.Path != "$.nodes[3]" || !slices.Equal(detail.NodePath, []uint32{0, 2}) {
		t.Fatalf("lost limit or location: %#v", detail)
	}

	unknown, err := decodeWireError([]byte(`{"code":"resource_limit","message":"limit reached","resource":"nodes","limit":4,"nodePath":[]}`))
	if err != nil || unknown.Actual != nil || unknown.NodePath == nil || len(unknown.NodePath) != 0 {
		t.Fatalf("lost omitted measurement or root path: %#v, %v", unknown, err)
	}
}

func TestWireDiagnosticsUseGeneratedSchema(t *testing.T) {
	result, err := decodeWireError([]byte(`{"code":"internal_error","message":"invalid output","phase":"inline","rule":"custom","offset":0,"path":"$.children[0]","span":{"start":0,"end":1},"payloadType":"example.Text"}`))

	if err != nil {
		t.Fatal(err)
	}

	if result.Phase != "inline" || result.Rule != "custom" || result.PayloadType != "example.Text" || result.Offset == nil || *result.Offset != 0 || result.Span == nil || result.Span.End != 1 {
		t.Fatalf("lost diagnostic: %#v", result)
	}

	for _, raw := range []string{
		`{"code":"unknown","message":"bad"}`,
		`{"code":"internal_error","message":"bad","phase":"unknown"}`,
		`{"code":"internal_error","message":"bad","offset":4294967296}`,
		`{"code":"invalid_edit","message":"bad","nodePath":[-1]}`,
		`{"code":"invalid_rule_output","message":"bad","nodePath":[null]}`,
		`{"code":"resource_limit","message":"bad","limit":0}`,
		`{"code":"resource_limit","message":"bad","resource":"","limit":0}`,
		`{"code":"resource_limit","message":"bad","resource":"nodes"}`,
		`{"code":"resource_limit","message":"bad","resource":"nodes","limit":null}`,
		`{"code":"resource_limit","message":"bad","resource":"nodes","limit":4294967296}`,
		`{"code":"resource_limit","message":"bad","resource":"nodes","limit":1,"actual":-1}`,
		`{"code":"internal_error","message":"bad","span":{"start":0}}`,
		`{"code":"internal_error","message":"bad","extra":true}`,
		`{"code":"internal_error","message":"bad","rule":"\ud800"}`,
	} {
		if _, err := decodeWireError([]byte(raw)); err == nil {
			t.Fatalf("accepted malformed diagnostic: %s", raw)
		}
	}

	if _, err := decodeWireError([]byte(`{"code":"internal_error","message":"bad","rule":null,"span":null,"offset":null}`)); err != nil {
		t.Fatalf("rejected schema-permitted null diagnostics: %v", err)
	}
}
