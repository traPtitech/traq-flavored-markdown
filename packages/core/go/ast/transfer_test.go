package ast

import (
	"bytes"
	"errors"
	"slices"
	"strings"
	"testing"

	"github.com/traPtitech/traq-flavored-markdown/packages/core/go/contract"
)

const (
	textKind   = `["commonmark.text",{"object":[["value","string"]]}]`
	groupKind  = `["group",{"object":[]}]`
	nestedKind = `["nested",{"object":[["values",{"array":"string"}]]}]`
)

type groupPayload struct{}

func (*groupPayload) NodePayload()                        {}
func (*groupPayload) DecodeScalar(key, value string) bool { return key == "" && value == "" }

func transferFactory(kind string) Payload {
	switch kind {
	case "commonmark.text":
		return &textPayload{}
	case "group":
		return &groupPayload{}
	case "nested":
		return &nestedPayload{}
	}

	return nil
}

func transferLayout(t testing.TB, options LayoutOptions, kinds ...string) *Layout {
	t.Helper()
	layout, err := CompileLayout([]byte("["+strings.Join(kinds, ",")+"]"), options)
	if err != nil {
		t.Fatal(err)
	}

	return layout
}

func transferFixture(t testing.TB, count int) (*Layout, Document, []byte) {
	t.Helper()
	const source = "日&amp;"
	roots := make([]NodeInput, count)

	for i := range roots {
		start := uint32(i * len(source))
		span := Span{Start: start, End: start + uint32(len(source))}
		middle := start + uint32(len("日"))
		kind, payload := "group", Payload(&groupPayload{})

		if i%8 == 0 {
			kind, payload = "nested", &nestedPayload{Values: []string{"日😀", "payload"}}
		}

		roots[i] = NewNode(kind, span, payload,
			NewNode("commonmark.text", Span{Start: start, End: middle}, &textPayload{Value: "日"}),
			NewNode("commonmark.text", Span{Start: middle, End: span.End}, &textPayload{Value: "&"}),
		)
	}

	built, err := BuildDocument(strings.Repeat(source, count), transferFactory, roots...)
	if err != nil {
		t.Fatal(err)
	}

	original := transferLayout(t, textLayout, groupKind, textKind, nestedKind)
	encoded, err := original.Encode(built)
	if err != nil {
		t.Fatal(err)
	}

	// Parse replies omit the original source. Prepare exactly that input.
	reply := []byte(encoded[:len(encoded)-len(built.Source())])
	contract.Header(reply).SetSource(contract.ExternalSource)
	doc, err := original.Decode(reply, built.Source(), transferFactory)
	if err != nil {
		t.Fatal(err)
	}

	return original, doc, reply
}

func TestFrameBindingIsIndependentOfHostAndInputBuffer(t *testing.T) {
	original, doc, reply := transferFixture(t, 2)
	frame, err := original.ReadFrame(reply, doc.Source())
	if err != nil {
		t.Fatal(err)
	}

	clear(reply)
	typed, err := frame.Bind(transferFactory)
	if err != nil {
		t.Fatal(err)
	}

	dynamic, err := frame.Bind(binaryFactory)
	if err != nil {
		t.Fatal(err)
	}

	typedNode, _ := typed.NodeAt(1)
	dynamicNode, _ := dynamic.NodeAt(1)
	if value, err := typedNode.PayloadAs[textPayload](); err != nil || value == nil || value.Value != "日" {
		t.Fatalf("first binding changed: %v %v", value, err)
	}

	if value, err := dynamicNode.PayloadAs[textPayload](); err != nil || value != nil {
		t.Fatal("second binding inherited the first payload type")
	}

	want, err := original.Encode(doc)
	if err != nil {
		t.Fatal(err)
	}

	for _, bound := range []Document{typed, dynamic} {
		if got, err := original.Encode(bound); err != nil || got != want {
			t.Fatalf("retained frame changed: %v", err)
		}
	}

	if _, err := original.EncodeFor(dynamic, transferFactory); err == nil {
		t.Fatal("matching wire layout bypassed the receiving payload type")
	}
}

func TestBindRetainsFrameDuringFactoryCalls(t *testing.T) {
	layout, doc, reply := transferFixture(t, 2)
	frame, err := layout.ReadFrame(reply, doc.Source())
	if err != nil {
		t.Fatal(err)
	}

	bound, err := frame.Bind(func(kind string) Payload {
		*frame = Frame{}
		return transferFactory(kind)
	})
	if err != nil {
		t.Fatal(err)
	}

	if !layout.Owns(bound) || !bytes.Equal(bound.JSON(), doc.JSON()) {
		t.Fatal("binding lost the validated frame")
	}
}

func TestTransferAndNodesKeepTheirSnapshotWhenDocumentIsReassigned(t *testing.T) {
	layout, doc, _ := transferFixture(t, 2)
	want, err := layout.Encode(doc)
	if err != nil {
		t.Fatal(err)
	}

	first, _ := doc.FirstChild()
	count := doc.NodeCount()
	nodes := doc.Nodes()
	got, err := layout.EncodeFor(&doc, func(kind string) Payload {
		doc = Document{}
		return transferFactory(kind)
	})
	if err != nil || got != want {
		t.Errorf("transfer lost the validated frame: %v", err)
	}

	if first.Kind() != "nested" || len(slices.Collect(nodes)) != count {
		t.Fatal("node or iterator lost its snapshot")
	}
}

func TestTransferKeepsOriginalTreeWhenFactoryChangesView(t *testing.T) {
	_, doc, _ := transferFixture(t, 2)
	view := &struct{ Document }{doc}
	target := transferLayout(t, LayoutOptions{}, textKind, nestedKind, groupKind)
	raw, err := target.EncodeFor(view, func(kind string) Payload {
		view.Document = Document{}
		return transferFactory(kind)
	})
	if err != nil {
		t.Fatal(err)
	}

	result, err := target.Decode([]byte(raw), "", transferFactory)
	if err != nil || !bytes.Equal(result.JSON(), doc.JSON()) {
		t.Fatalf("transfer changed during validation: %v", err)
	}
}

func TestTransferRevalidatesLayoutAndReceivingFactory(t *testing.T) {
	original, doc, _ := transferFixture(t, 2)
	if !original.Owns(doc) {
		t.Fatal("original layout must own the document")
	}

	// Even reusing the address of a Layout must not authorize the old frame.
	*original = *transferLayout(t, LayoutOptions{}, textKind, nestedKind, groupKind)
	if original.Owns(doc) {
		t.Fatal("a different layout accepted the old frame as its own")
	}

	if err := original.ValidateFor(doc, transferFactory); err != nil {
		t.Fatalf("host-only validation rejected a compatible layout: %v", err)
	}

	if err := original.ValidateFor(doc, func(string) Payload { return nil }); err == nil {
		t.Fatal("host-only validation skipped the receiving factory")
	}

	raw, err := original.EncodeFor(doc, transferFactory)
	if err != nil {
		t.Fatal(err)
	}

	transferred, err := original.Decode([]byte(raw), "", transferFactory)
	if err != nil || !bytes.Equal(transferred.JSON(), doc.JSON()) {
		t.Fatalf("reordered kinds or source text changed: %v", err)
	}

	_, err = original.EncodeFor(doc, func(kind string) Payload {
		if kind == "commonmark.text" {
			return nil
		}

		return transferFactory(kind)
	})

	var detail *ValidationError
	if !errors.As(err, &detail) || detail.Path != "$.nodes[1].kind" || !slices.Equal(detail.NodePath, []uint32{0, 0}) {
		t.Fatalf("lost the receiving factory error: %#v", err)
	}
}

func TestTransferRetainsNodeLocationAndPayloadCause(t *testing.T) {
	original, doc, _ := transferFixture(t, 1)
	unknown := transferLayout(t, LayoutOptions{}, nestedKind)
	incompatible := transferLayout(t, LayoutOptions{}, nestedKind, `["commonmark.text",{"object":[["other","string"]]}]`)

	check := func(err error, field string) {
		t.Helper()

		var detail *ValidationError
		if !errors.As(err, &detail) || detail.Path != "$.nodes[1]."+field || !slices.Equal(detail.NodePath, []uint32{0, 0}) ||
			detail.Span == nil || *detail.Span != (Span{Start: 0, End: 3}) {
			t.Fatalf("missing node context for %s: %#v", field, err)
		}

		if field == "data" && !errors.Is(err, contract.ErrBinary) {
			t.Fatalf("lost scalar codec failure: %v", err)
		}
	}

	_, err := unknown.Encode(doc)
	check(err, "kind")

	_, err = incompatible.Encode(doc)
	check(err, "data")

	_, err = original.EncodeFor(doc, func(kind string) Payload {
		if kind == "commonmark.text" {
			return &groupPayload{}
		}

		return transferFactory(kind)
	})
	check(err, "data")
}

func TestTransferChecksTargetScalarShape(t *testing.T) {
	_, doc, _ := transferFixture(t, 2)

	for _, layout := range []string{
		`["commonmark.text",{"object":[["other","string"]]}]`,
		`["commonmark.text",{"object":[["value","boolean"]]}]`,
		`["commonmark.text",{"object":[["value",{"variants":["日"]}]]}]`,
		`["commonmark.text",{"object":[]}]`,
	} {
		target := transferLayout(t, LayoutOptions{}, groupKind, layout, nestedKind)
		if _, err := target.Encode(doc); err == nil {
			t.Errorf("incompatible scalar layout accepted: %s", layout)
		}
	}

	for _, layout := range []string{
		`["commonmark.text",{"object":[["value",{"nullable":"string"}]]}]`,
		`["commonmark.text",{"choice":[{"object":[["value",{"literal":"日"}]]},{"object":[["value",{"literal":"&"}]]}]}]`,
	} {
		target := transferLayout(t, LayoutOptions{}, groupKind, layout, nestedKind)
		if _, err := target.EncodeFor(doc, transferFactory); err != nil {
			t.Errorf("compatible scalar rejected: %s: %v", layout, err)
		}
	}
}

func BenchmarkDocumentTransfer(b *testing.B) {
	original, doc, reply := transferFixture(b, 256)
	target := transferLayout(b, LayoutOptions{}, textKind, nestedKind, groupKind)

	b.Run("Decode", func(b *testing.B) {
		b.ReportAllocs()

		for b.Loop() {
			if _, err := original.Decode(reply, doc.Source(), transferFactory); err != nil {
				b.Fatal(err)
			}
		}
	})

	b.Run("SameLayout", func(b *testing.B) {
		b.ReportAllocs()

		for b.Loop() {
			if _, err := original.Encode(doc); err != nil {
				b.Fatal(err)
			}
		}
	})

	b.Run("OtherLayout", func(b *testing.B) {
		b.ReportAllocs()

		for b.Loop() {
			if _, err := target.Encode(doc); err != nil {
				b.Fatal(err)
			}
		}
	})

	b.Run("OtherLayoutAndFactory", func(b *testing.B) {
		b.ReportAllocs()

		for b.Loop() {
			if _, err := target.EncodeFor(doc, transferFactory); err != nil {
				b.Fatal(err)
			}
		}
	})
}

func TestTransferResolvesNestedFieldsByName(t *testing.T) {
	const left = `["name","string"],["count","uint"]`
	const right = `["count","uint"],["name","string"]`

	layout := func(fields string) *Layout {
		return transferLayout(t, LayoutOptions{}, `["node",{"object":[["items",{"array":{"object":[`+fields+`]}}]]}]`)
	}

	original, receiver := layout(left), layout(right)
	const input = `{"source":"","children":[{"kind":"node","span":{"start":0,"end":0},"data":{"items":[{"name":"a","count":1},{"name":"b","count":2}]}}]}`
	doc, err := DecodeDocument([]byte(input), binaryFactory)
	if err != nil {
		t.Fatal(err)
	}

	for _, target := range []*Layout{original, receiver, original} {
		raw, err := target.Encode(doc)
		if err != nil {
			t.Fatal(err)
		}

		next, err := target.Decode([]byte(raw), "", binaryFactory)
		if err != nil {
			t.Fatal(err)
		}

		if !bytes.Equal(next.JSON(), doc.JSON()) {
			t.Fatalf("reordered fields changed the payload: %s", next.JSON())
		}

		doc = next
	}
}
