package ast

import (
	"encoding/json"
	"os"
	"testing"
)

func TestSharedLayoutFixtures(t *testing.T) {
	raw, err := os.ReadFile("../../../../tests/fixtures/tfmb-layout.json")
	if err != nil {
		t.Fatal(err)
	}

	var fixtures []struct {
		Name       string
		Valid      bool
		Layout     json.RawMessage
		SourceText SourceTextLayout
	}

	if err := json.Unmarshal(raw, &fixtures); err != nil {
		t.Fatal(err)
	}

	for _, fixture := range fixtures {
		t.Run(fixture.Name, func(t *testing.T) {
			_, err := CompileLayout(fixture.Layout, LayoutOptions{SourceText: fixture.SourceText})
			if (err == nil) != fixture.Valid {
				t.Fatalf("valid = %v, got error %v", fixture.Valid, err)
			}
		})
	}
}

func TestLayoutDepthIncludesRoot(t *testing.T) {
	shape := `"string"`

	for depth := 1; depth < 32; depth++ {
		shape = `{"array":` + shape + `}`
	}

	if _, err := CompileLayout([]byte(`[["node",`+shape+`]]`), LayoutOptions{}); err != nil {
		t.Fatal(err)
	}

	if _, err := CompileLayout([]byte(`[["node",{"array":`+shape+`}]]`), LayoutOptions{}); err == nil {
		t.Fatal("accepted a 33-level layout")
	}
}

func TestSourceTextLayoutUsesConfiguredKindAndField(t *testing.T) {
	schema := []byte(`[["example",{"object":[["raw","string"]]}]]`)
	layout, err := CompileLayout(schema, LayoutOptions{SourceText: SourceTextLayout{Kind: "example", Field: "raw"}})
	if err != nil {
		t.Fatal(err)
	}

	document, err := DecodeDocument([]byte(`{"source":"ab","children":[{"kind":"example","span":{"start":0,"end":2},"data":{"raw":"ab"}}]}`), binaryFactory)
	if err != nil {
		t.Fatal(err)
	}

	encoded, err := layout.Encode(document)
	if err != nil {
		t.Fatal(err)
	}

	if len(encoded) != headerSize+recordSize+2 {
		t.Fatal("source text copied into payload")
	}

	decoded, err := layout.Decode([]byte(encoded), "", binaryFactory)
	if err != nil {
		t.Fatal(err)
	}

	payload, err := decoded.Children()[0].PayloadAs[binaryPayload]()
	if err != nil || payload == nil || (*payload)["raw"] != "ab" {
		t.Fatalf("payload: %+v %v", payload, err)
	}

	if _, err := CompileLayout(schema, LayoutOptions{SourceText: SourceTextLayout{Kind: "example", Field: "unexpected"}}); err == nil {
		t.Fatal("invalid source field accepted")
	}

	limited, err := CompileLayout(schema, LayoutOptions{Limits: Limits{SourceBytes: 1, Nodes: 2, PayloadBytes: 32, Depth: 2}})
	if err != nil {
		t.Fatal(err)
	}

	if _, err := limited.Encode(document); err == nil {
		t.Fatal("source exceeds negotiated limit")
	}
}

func TestArrayItemsMayOccupyZeroBytes(t *testing.T) {
	schema := []byte(`[["example",{"object":[["flags",{"array":{"object":[]}}]]}]]`)
	layout, err := CompileLayout(schema, LayoutOptions{})
	if err != nil {
		t.Fatal(err)
	}

	doc, err := DecodeDocument([]byte(`{"source":"","children":[{"kind":"example","span":{"start":0,"end":0},"data":{"flags":[{},{}]}}]}`), binaryFactory)
	if err != nil {
		t.Fatal(err)
	}

	frame, err := layout.Encode(doc)
	if err != nil {
		t.Fatal(err)
	}

	decoded, err := layout.Decode([]byte(frame), "", binaryFactory)
	if err != nil {
		t.Fatal(err)
	}

	if string(doc.JSON()) != string(decoded.JSON()) {
		t.Fatalf("round trip: %s", decoded.JSON())
	}
}
