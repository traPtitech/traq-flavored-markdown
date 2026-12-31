package ast

import (
	"errors"
	"fmt"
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
			checkFrameBoundary(t, document, schema, options, "payload_bytes")
		})
	}
}

func TestFrameTreeLimits(t *testing.T) {
	doc, err := DecodeDocument([]byte(`{"source":"ab","children":[{"kind":"node","span":{"start":0,"end":2},"data":{},"children":[{"kind":"node","span":{"start":0,"end":2},"data":{}}]}]}`), binaryFactory)
	if err != nil {
		t.Fatal(err)
	}

	options := LayoutOptions{Limits: Limits{SourceBytes: 2, Nodes: 2, Depth: 2, PayloadBytes: 1}}
	for _, resource := range []string{"source_bytes", "nodes", "depth"} {
		t.Run(resource, func(t *testing.T) {
			checkFrameBoundary(t, doc, []byte(`[["node",{"object":[]}]]`), options, resource)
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
	checkFrameBoundary(t, doc, []byte(`[["node",{"object":[["value","string"]]}]]`), options, "payload_bytes")
}

func checkFrameBoundary(t *testing.T, doc *Document, schema []byte, options LayoutOptions, resource string) {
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

	var bound *int
	switch resource {
	case "payload_bytes":
		bound = &options.Limits.PayloadBytes
	case "nodes":
		bound = &options.Limits.Nodes
	case "depth":
		bound = &options.Limits.Depth
	case "source_bytes":
		bound = &options.Limits.SourceBytes
	default:
		t.Fatalf("unknown limit %q", resource)
	}

	*bound -= 1
	smaller, err := CompileLayout(schema, options)
	if err != nil {
		t.Fatal(err)
	}

	_, writeErr := smaller.Encode(decoded)
	_, readErr := smaller.Decode([]byte(frame), "", binaryFactory)
	for op, err := range map[string]error{"encode": writeErr, "decode": readErr} {
		var validation *ValidationError
		if !errors.As(err, &validation) || validation.Resource != resource {
			t.Errorf("%s above %s: %v", op, resource, err)
			continue
		}

		if validation.Limit == nil || *validation.Limit != uint32(*bound) || validation.Actual == nil || *validation.Actual != uint32(*bound+1) {
			t.Errorf("%s lost %s limit or measurement: %#v", op, resource, validation)
		}

		if resource == "payload_bytes" {
			id := doc.NodeCount() - 1
			node, _ := doc.NodeAt(id)

			if validation.Path != fmt.Sprintf("$.nodes[%d].data", id) ||
				!slices.Equal(validation.NodePath, []uint32{uint32(id)}) ||
				validation.Span == nil || *validation.Span != node.Span() {
				t.Errorf("%s lost payload location: %#v", op, validation)
			}
		}

		if resource == "depth" && !slices.Equal(validation.NodePath, []uint32{0, 0}) {
			t.Errorf("%s lost node path: %v", op, validation.NodePath)
		}
	}
}
