package ast

import (
	"bytes"
	"encoding/json"
	"errors"
	"testing"
)

type mutatingPayload struct{}

func (*mutatingPayload) NodePayload() {}

func (*mutatingPayload) UnmarshalJSON(raw []byte) error {
	raw[0] = '!'
	return nil
}

func (*mutatingPayload) MarshalJSON() ([]byte, error) { return []byte(`{"changed":true}`), nil }

func TestPayloadCodecsCannotRewriteOwnedWireData(t *testing.T) {
	raw := []byte(`{"source":"","children":[{"kind":"custom","span":{"start":0,"end":0},"data":{}}]}`)
	original := bytes.Clone(raw)
	document, err := DecodeDocument(raw, func(string) Payload { return &mutatingPayload{} })
	if err != nil {
		t.Fatal(err)
	}

	raw[0] = '!'

	if err := document.Children()[0].DecodePayload(&mutatingPayload{}); err != nil {
		t.Fatal(err)
	}

	if string(document.JSON()) != string(original) || string(document.Children()[0].PayloadJSON()) != "{}" {
		t.Fatal("payload codec changed the owned wire snapshot")
	}
}

func TestDecodePayloadRejectsTypedNil(t *testing.T) {
	raw := []byte(`{"source":"","children":[{"kind":"custom","span":{"start":0,"end":0},"data":{}}]}`)
	document, err := DecodeDocument(raw, func(string) Payload { return &nestedPayload{} })
	if err != nil {
		t.Fatal(err)
	}

	err = document.Children()[0].DecodePayload((*nestedPayload)(nil))
	var detail *ValidationError
	if !errors.As(err, &detail) || detail.Path != "$.data" {
		t.Fatalf("expected a validation error for typed nil: %v", err)
	}
}

func TestBuildDocumentReportsInvalidPayloadUTF8(t *testing.T) {
	input := NewNode("custom", Span{}, &nestedPayload{Values: []string{"\xff"}})
	_, err := BuildDocument("", func(string) Payload { return &nestedPayload{} }, input)
	var detail *ValidationError
	if !errors.Is(err, ErrInvalidUTF8) || !errors.As(err, &detail) || detail.Path != "$.children[0].data" {
		t.Fatalf("expected an invalid UTF-8 payload error: %v", err)
	}
}

func FuzzDocumentRoundtrip(f *testing.F) {
	for _, raw := range []string{
		`{"source":"","children":[]}`,
		`{"source":"日😀","children":[{"kind":"custom","span":{"start":0,"end":7},"data":{"values":["日😀"]}}]}`,
		`{"source":"x","children":[{"kind":"custom","span":{"start":0,"end":9},"data":{}}]}`,
	} {
		f.Add([]byte(raw))
	}

	f.Fuzz(func(t *testing.T, raw []byte) {
		if len(raw) > 4096 {
			return
		}

		factory := func(string) Payload { return &nestedPayload{} }
		document, err := DecodeDocument(raw, factory)
		if err != nil {
			return
		}

		copy, err := DecodeDocument(document.JSON(), factory)
		if err != nil || string(copy.JSON()) != string(document.JSON()) {
			t.Fatalf("roundtrip: %v", err)
		}
	})
}

type nestedPayload struct {
	Values []string `json:"values"`
}

func (*nestedPayload) NodePayload() {}

func TestDocumentOwnsTreePayloads(t *testing.T) {
	factory := func(string) Payload { return &nestedPayload{} }
	input := &nestedPayload{Values: []string{"original"}}
	document, err := BuildDocument("x", factory, NewNode("custom", Span{End: 1}, input))

	if err != nil {
		t.Fatal(err)
	}

	input.Values[0] = "changed"
	view := document.Children()
	var payload nestedPayload

	if err := view[0].DecodePayload(&payload); err != nil {
		t.Fatal(err)
	}

	if payload.Values[0] != "original" {
		t.Fatal("snapshot aliases caller payload")
	}

	payload.Values[0] = "changed again"
	view[0] = Node{}
	bytes := document.JSON()
	bytes[0] = '!'

	if err := document.Children()[0].DecodePayload(&payload); err != nil {
		t.Fatal(err)
	}

	if payload.Values[0] != "original" || document.Source() != "x" {
		t.Fatal("snapshot changed")
	}

	if (&Document{}).IsValid() {
		t.Fatal("zero document must not carry validation proof")
	}

	if _, err := json.Marshal(&Document{}); err == nil {
		t.Fatal("encoded invalid zero document")
	}
}

func TestBuildDocumentCapturesChildrenAndValidatesTheirStructure(t *testing.T) {
	children := []NodeInput{NewNode("text", Span{}, shapeFactory("text"))}
	paragraph := NewNode("paragraph", Span{}, shapeFactory("paragraph"), children...)
	children[0] = paragraph

	doc, err := BuildDocument("", shapeFactory, paragraph)
	if err != nil || doc.NodeCount() != 2 || doc.Children()[0].Children()[0].Kind() != "text" {
		t.Fatalf("unexpected tree: %v %v", doc, err)
	}

	invalid := NewNode("paragraph", Span{}, shapeFactory("paragraph"), children...)
	_, err = BuildDocument("", shapeFactory, invalid)
	var detail *ValidationError
	if !errors.As(err, &detail) || detail.Path != "$.children[0].children" {
		t.Fatalf("expected a structural error: %v", err)
	}
}

type configuredPayload struct{ ready bool }

func (*configuredPayload) NodePayload() {}

func (p *configuredPayload) UnmarshalJSON([]byte) error {
	if !p.ready {
		return errUnconfigured
	}

	return nil
}

var errUnconfigured = errors.New("payload requires configuration")

func TestPayloadAsDistinguishesMismatchFromDecoderFailure(t *testing.T) {
	factory := func(string) Payload { return &configuredPayload{ready: true} }
	doc, err := DecodeDocument([]byte(`{"source":"","children":[{"kind":"custom","span":{"start":0,"end":0},"data":{}}]}`), factory)
	if err != nil {
		t.Fatal(err)
	}

	node, _ := doc.NodeAt(0)

	for _, other := range []Node{node, {}} {
		if payload, err := other.PayloadAs[nestedPayload](); payload != nil || err != nil {
			t.Fatalf("unrelated type: %v %v", payload, err)
		}
	}

	if payload, err := node.PayloadAs[configuredPayload](); payload != nil || !errors.Is(err, errUnconfigured) {
		t.Fatalf("decoder failure: %v %v", payload, err)
	}

	if err := node.DecodePayload(&configuredPayload{ready: true}); err != nil {
		t.Fatal(err)
	}
}
