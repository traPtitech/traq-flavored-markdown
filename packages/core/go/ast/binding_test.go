package ast

import (
	"encoding/binary"
	"math"
	"testing"

	"github.com/traPtitech/traq-flavored-markdown/packages/core/go/contract"
)

type scoresPayload struct{ Scores []uint8 }

func (*scoresPayload) NodePayload() {}

func (p *scoresPayload) UnmarshalJSON([]byte) error {
	return malformed
}

func (p *scoresPayload) DecodeContract(value contract.Value) error {
	object, err := contract.Object(value)
	if err != nil {
		return err
	}

	scores, _ := object.Lookup("scores")
	return contract.Array(scores, &p.Scores, contract.Decode[uint8])
}

func TestBinaryBindingsOwnDetachedPayloads(t *testing.T) {
	layout, err := CompileLayout([]byte(`[["scores",{"object":[["scores",{"array":"uint"}]]}]]`), LayoutOptions{})
	if err != nil {
		t.Fatal(err)
	}

	doc, err := DecodeDocument([]byte(`{"source":"","children":[{"kind":"scores","span":{"start":0,"end":0},"data":{"scores":[1,2]}}]}`), binaryFactory)
	if err != nil {
		t.Fatal(err)
	}

	raw, err := layout.Encode(doc)
	if err != nil {
		t.Fatal(err)
	}

	input := []byte(raw)
	frame, err := layout.ReadFrame(input, "")
	if err != nil {
		t.Fatal(err)
	}
	clear(input)

	factory := func(string) Payload { return new(scoresPayload) }
	bound, err := frame.Bind(factory)
	if err != nil {
		t.Fatal(err)
	}

	for range 2 {
		payload, err := bound.Children()[0].PayloadAs[scoresPayload]()
		if err != nil || payload == nil || len(payload.Scores) != 2 || payload.Scores[0] != 1 {
			t.Fatalf("unexpected scores: %+v %v", payload, err)
		}

		payload.Scores[0] = 3
	}

	if _, err := frame.Bind(func(string) Payload { return new(mutatingPayload) }); err != nil {
		t.Fatal(err)
	}

	rebound, err := frame.Bind(binaryFactory)
	if err != nil || string(rebound.JSON()) != string(doc.JSON()) {
		t.Fatalf("payload changed across bindings: %v", err)
	}
}

func TestBinaryFloatsMustBeFiniteBeforeBinding(t *testing.T) {
	layout, err := CompileLayout([]byte(`[["amount",{"object":[["value","float"]]}]]`), LayoutOptions{})
	if err != nil {
		t.Fatal(err)
	}

	for _, value := range []float64{math.NaN(), math.Inf(1), math.Inf(-1)} {
		data := binary.LittleEndian.AppendUint64(nil, math.Float64bits(value))
		decoder := frameDecoder{budget: payloadBudget{work: 100}}

		if _, err := decoder.data(layout.kinds[0], 0, Span{}, data); err == nil {
			t.Fatalf("accepted non-finite value %v", value)
		}
	}
}
