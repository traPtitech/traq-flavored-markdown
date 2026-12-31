package ast

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"reflect"
	"slices"
	"testing"
)

func TestBindRetainsFlatAndTreeLocations(t *testing.T) {
	node := func(kind string, children ...NodeInput) NodeInput {
		return NewNode(kind, Span{}, &binaryPayload{}, children...)
	}

	doc, err := BuildDocument("", binaryFactory,
		node("known", node("known")),
		node("known", node("known", node("known")), node("unknown")),
	)
	if err != nil {
		t.Fatal(err)
	}

	layout, err := CompileLayout([]byte(`[["known",{"object":[]}],["unknown",{"object":[]}]]`), LayoutOptions{})
	if err != nil {
		t.Fatal(err)
	}

	raw, err := layout.Encode(doc)
	if err != nil {
		t.Fatal(err)
	}

	_, err = layout.Decode([]byte(raw), "", func(kind string) Payload {
		if kind == "unknown" {
			return nil
		}
		return binaryFactory(kind)
	})

	var detail *ValidationError
	if !errors.As(err, &detail) || detail.Path != "$.nodes[5].kind" || !slices.Equal(detail.NodePath, []uint32{1, 1}) {
		t.Fatalf("invalid nested payload diagnostic: %#v", err)
	}
}

func TestFrameLogicalLimits(t *testing.T) {
	for _, tc := range []struct {
		name       string
		fields     string
		data       string
		sourceText bool
		bytes      int
	}{
		{"stored string", `["value","string"]`, `{"value":"ab"}`, false, 2},
		{"source reference", `["value","string"]`, `{"value":"ab"}`, true, 2},
		{"empty objects", `["items",{"array":{"object":[]}}]`, `{"items":[{},{}]}`, false, 2},
		{"nested strings", `["items",{"array":{"nullable":"string"}}]`, `{"items":["é",null]}`, false, 4},
		{"fixed fields", `["name","string"],["amount","uint"],["enabled","boolean"],["color",{"variants":["green"]}],["type",{"literal":"fixed"}]`, `{"name":"ab","amount":12345,"enabled":true,"color":"green","type":"fixed"}`, false, 2},
	} {
		t.Run(tc.name, func(t *testing.T) {
			raw := `{"source":"ab","children":[{"kind":"node","span":{"start":0,"end":2},"data":` + tc.data + `}]}`
			document, err := DecodeDocument([]byte(raw), binaryFactory)
			if err != nil {
				t.Fatal(err)
			}

			schema := []byte(`[["node",{"object":[` + tc.fields + `]}]]`)
			options := LayoutOptions{Limits: DefaultLimits()}
			if tc.sourceText {
				options.SourceText = SourceTextLayout{Kind: "node", Field: "value"}
			}

			options.Limits.PayloadBytes = tc.bytes
			checkPayloadBoundary(t, document, schema, options)
		})
	}
}

func TestFrameLogicalLimitAcrossNodes(t *testing.T) {
	doc, err := DecodeDocument([]byte(`{"source":"ab","children":[
		{"kind":"node","span":{"start":0,"end":1},"data":{"value":"a"}},
		{"kind":"node","span":{"start":1,"end":2},"data":{"value":"x"}}
	]}`), binaryFactory)
	if err != nil {
		t.Fatal(err)
	}

	options := LayoutOptions{
		Limits:     DefaultLimits(),
		SourceText: SourceTextLayout{Kind: "node", Field: "value"},
	}
	options.Limits.PayloadBytes = 2
	checkPayloadBoundary(t, doc, []byte(`[["node",{"object":[["value","string"]]}]]`), options)
}

type frameLimitFailure struct {
	Resource      string
	Limit, Actual uint32
	Location      struct {
		NodePath []uint32
		Span     *Span
	}
}

func (failure frameLimitFailure) path(doc *Document) string {
	if failure.Resource == "source_bytes" {
		return "$.source"
	}

	path := "$"
	siblings := doc.Children()

	for _, index := range failure.Location.NodePath {
		node := siblings[index]
		path = fmt.Sprintf("$.nodes[%d]", node.ID())
		siblings = node.Children()
	}

	if failure.Resource == "payload_bytes" {
		path += ".data"
	}

	return path
}

func checkPayloadBoundary(t *testing.T, doc *Document, schema []byte, options LayoutOptions) {
	t.Helper()
	id := doc.NodeCount() - 1
	node, _ := doc.NodeAt(id)
	actual := uint32(options.Limits.PayloadBytes)
	failure := frameLimitFailure{Resource: "payload_bytes", Limit: actual - 1, Actual: actual}
	failure.Location.NodePath = []uint32{uint32(id)}
	failure.Location.Span = new(node.Span())
	checkFrameBoundary(t, doc, schema, options, failure)
}

func checkFrameBoundary(t *testing.T, doc *Document, schema []byte, options LayoutOptions, failure frameLimitFailure) {
	t.Helper()
	exact, err := CompileLayout(schema, options)
	if err != nil {
		t.Fatal(err)
	}

	frame, err := exact.Encode(doc)
	if err != nil {
		t.Fatalf("encode at limit: %v", err)
	}

	decoded, err := exact.Decode([]byte(frame), "", binaryFactory)
	if err != nil {
		t.Fatalf("decode at limit: %v", err)
	}

	limit := int(failure.Limit)
	switch failure.Resource {
	case "source_bytes":
		options.Limits.SourceBytes = limit
	case "nodes":
		options.Limits.Nodes = limit
	case "depth":
		options.Limits.Depth = limit
	case "payload_bytes":
		options.Limits.PayloadBytes = limit
	default:
		t.Fatalf("unknown limit %q", failure.Resource)
	}

	smaller, err := CompileLayout(schema, options)
	if err != nil {
		t.Fatal(err)
	}

	_, writeErr := smaller.Encode(decoded)
	_, readErr := smaller.Decode([]byte(frame), "", binaryFactory)

	for op, err := range map[string]error{"encode": writeErr, "decode": readErr} {
		var detail *ValidationError
		if !errors.As(err, &detail) || detail.Resource != failure.Resource ||
			detail.Limit == nil || *detail.Limit != failure.Limit || detail.Actual == nil || *detail.Actual != failure.Actual {
			t.Errorf("%s %s: %#v", op, failure.Resource, err)
			continue
		}

		location := failure.Location
		if !slices.Equal(detail.NodePath, location.NodePath) || !reflect.DeepEqual(detail.Span, location.Span) {
			t.Errorf("%s %s location: %#v", op, failure.Resource, detail)
		}

		if path := failure.path(doc); detail.Path != path {
			t.Errorf("%s %s path: got %s, want %s", op, failure.Resource, detail.Path, path)
		}
	}
}

func TestSharedDocumentLimits(t *testing.T) {
	raw, err := os.ReadFile("../../../../tests/fixtures/document-limits.json")
	if err != nil {
		t.Fatal(err)
	}

	var fixture struct {
		Document json.RawMessage
		Usage    Limits
		Failures []frameLimitFailure
	}

	if err := json.Unmarshal(raw, &fixture); err != nil {
		t.Fatal(err)
	}

	doc, err := DecodeDocument(fixture.Document, binaryFactory)
	if err != nil {
		t.Fatal(err)
	}

	schema := []byte(`[["node",{"object":[["value","string"]]}]]`)

	for _, failure := range fixture.Failures {
		t.Run(failure.Resource, func(t *testing.T) {
			checkFrameBoundary(t, doc, schema, LayoutOptions{Limits: fixture.Usage}, failure)
		})
	}
}
