package ast

import "testing"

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

	payload, ok, err := PayloadAs[binaryPayload](decoded.Document.Children()[0])
	if err != nil || !ok || payload["raw"] != "ab" {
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

	reply, err := layout.Decode([]byte(frame), "", binaryFactory)
	if err != nil {
		t.Fatal(err)
	}

	if string(doc.JSON()) != string(reply.Document.JSON()) {
		t.Fatalf("round trip: %s", reply.Document.JSON())
	}
}
