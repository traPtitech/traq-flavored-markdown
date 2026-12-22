package ast

import (
	"errors"
	"testing"
)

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

	reply, err := exact.Decode([]byte(frame), "", binaryFactory)
	if err != nil {
		t.Fatalf("decode at limit: %v", err)
	}

	switch resource {
	case "payload_bytes":
		options.Limits.PayloadBytes--
	case "nodes":
		options.Limits.Nodes--
	case "depth":
		options.Limits.Depth--
	case "source_bytes":
		options.Limits.SourceBytes--
	}

	smaller, err := CompileLayout(schema, options)
	if err != nil {
		t.Fatal(err)
	}

	_, writeErr := smaller.Encode(reply.Document)
	_, readErr := smaller.Decode([]byte(frame), "", binaryFactory)
	for op, err := range map[string]error{"encode": writeErr, "decode": readErr} {
		var validation *ValidationError
		if !errors.As(err, &validation) || validation.Resource != resource {
			t.Errorf("%s above %s: %v", op, resource, err)
		}
	}
}
