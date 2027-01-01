package ast

import (
	"bytes"
	"encoding/binary"
	"encoding/json"
	"reflect"
	"strings"
	"testing"
)

type binaryPayload map[string]any

func (*binaryPayload) NodePayload() {}
func binaryFactory(string) Payload  { return new(binaryPayload) }

var textLayout = LayoutOptions{SourceText: SourceTextLayout{Kind: "commonmark.text", Field: "value"}}

func TestChoiceUsesSharedLiteralAndPreservesIndices(t *testing.T) {
	const schema = `[["style",{"choice":[
		{"object":[["$tag",{"literal":"plain"}]]},
		{"object":[["flag","boolean"],["$tag",{"literal":"active"}]]}
	]}]]`
	const source = `{"source":"","children":[{"kind":"style","span":{"start":0,"end":0},"data":{"$tag":"active","flag":true}}]}`

	for _, name := range []string{"type", "kind", "__proto__"} {
		layout, err := CompileLayout([]byte(strings.ReplaceAll(schema, "$tag", name)), LayoutOptions{})
		if err != nil {
			t.Fatal(err)
		}

		doc, err := DecodeDocument([]byte(strings.ReplaceAll(source, "$tag", name)), binaryFactory)
		if err != nil {
			t.Fatal(err)
		}

		frame, err := layout.Encode(doc)
		if err != nil {
			t.Fatal(err)
		}

		if payload := frame[headerSize+recordSize:]; payload != "\x01\x01" {
			t.Fatalf("unexpected %s payload: %x", name, payload)
		}

		decoded, err := layout.Decode([]byte(frame), "", binaryFactory)
		if err != nil {
			t.Fatal(err)
		}

		payload, err := decoded.Children()[0].PayloadAs[binaryPayload]()
		if err != nil || payload == nil || (*payload)[name] != "active" || (*payload)["flag"] != true {
			t.Fatalf("unexpected %s payload: %+v %v", name, payload, err)
		}
	}
}

func TestVariantIndicesFollowDeclarationOrder(t *testing.T) {
	layout, err := CompileLayout([]byte(`[["color",{"variants":["red","blue","green"]}]]`), LayoutOptions{})
	if err != nil {
		t.Fatal(err)
	}

	color := layout.kinds[0]
	for i, tag := range []string{"red", "blue", "green"} {
		encoded, err := color.write(nil, tag, &payloadBudget{})
		if err != nil || !bytes.Equal(encoded, []byte{byte(i)}) {
			t.Fatalf("encoding %q: %x, %v", tag, encoded, err)
		}
	}

	for _, invalid := range []any{"unknown", 0, nil} {
		if _, err := color.write(nil, invalid, &payloadBudget{}); err == nil {
			t.Fatalf("accepted %v", invalid)
		}
	}
}

func TestLayoutRoundTrip(t *testing.T) {
	l, err := CompileLayout([]byte(`[["commonmark.text",{"object":[["value","string"]]}],["custom",{"object":[["items",{"array":{"choice":[{"object":[["type",{"literal":"amount"}],["value","float"]]},{"object":[["type",{"literal":"flag"}],["value","boolean"]]}]}}],["size","uint"],["label",{"nullable":"string"}],["color",{"variants":["red","blue"]}]]}]]`), textLayout)
	if err != nil {
		t.Fatal(err)
	}

	raw := []byte(`{"source":"日","children":[{"kind":"custom","span":{"start":0,"end":3},"data":{"items":[{"type":"amount","value":1.25},{"type":"flag","value":true}],"size":4294967295,"label":null,"color":"blue"},"children":[{"kind":"commonmark.text","span":{"start":0,"end":3},"data":{"value":"日"}}]}]}`)
	d, err := DecodeDocument(raw, binaryFactory)
	if err != nil {
		t.Fatal(err)
	}

	frame, err := l.Encode(d)
	if err != nil {
		t.Fatal(err)
	}

	if binary.LittleEndian.Uint16([]byte(frame)[headerSize+recordSize+6:]) != 1 {
		t.Fatal("missing source reference")
	}

	decoded, err := l.Decode([]byte(frame), "", binaryFactory)
	if err != nil {
		t.Fatal(err)
	}

	var before, after any
	if json.Unmarshal(raw, &before) != nil || json.Unmarshal(decoded.JSON(), &after) != nil || !reflect.DeepEqual(before, after) {
		t.Fatal(string(decoded.JSON()))
	}

	if l.Owns(d) || !l.Owns(decoded) {
		t.Fatal("only the decoded document belongs to this layout")
	}

	if _, err := l.EncodeFor(decoded, func(string) Payload { return nil }); err == nil {
		t.Fatal("a matching layout bypassed the receiving factory")
	}

	cached, err := l.Encode(decoded)
	if err != nil || cached != frame {
		t.Fatal(err)
	}

	for i := range len(frame) {
		if _, err := l.Decode([]byte(frame[:i]), "", binaryFactory); err == nil {
			t.Fatalf("accepted truncation at %d", i)
		}
	}

	offsets := []int{0, 4, 8, 12, headerSize + 2*recordSize}

	for _, base := range []int{headerSize, headerSize + recordSize} {
		for _, field := range []int{0, 2, 4, 6, 8, 12, 16} {
			offsets = append(offsets, base+field)
		}
	}

	for _, off := range offsets {
		bad := bytes.Clone([]byte(frame))
		bad[off] = 255
		if bad[off] == frame[off] {
			bad[off] = 0
		}

		if _, err := l.Decode(bad, "", binaryFactory); err == nil {
			t.Fatalf("accepted corruption at %d", off)
		}
	}
}

func TestInvalidLayouts(t *testing.T) {
	for _, schema := range []string{
		`null`,
		`[["a","bool"]]`,
		`[["a","uint"],["a","string"]]`,
		`[["a",{"choice":[{}]}]]`,
		`[["a",{"object":[["x","uint"],["x","uint"]]}]]`,
		`[["a",{"variants":["red","red"]}]]`,
		`[["a",{"choice":[{"object":[["type",{"literal":"x"}]]},{"object":[["type",{"literal":"x"}]]}]}]]`,
	} {
		if _, err := CompileLayout([]byte(schema), LayoutOptions{}); err == nil {
			t.Fatal(schema)
		}
	}
}

func FuzzBinaryFrame(f *testing.F) {
	layout, err := CompileLayout([]byte(`[["commonmark.text",{"object":[["value","string"]]}]]`), textLayout)
	if err != nil {
		f.Fatal(err)
	}

	f.Add([]byte("TFMB"))
	f.Add(append([]byte("TFMB"), make([]byte, headerSize-4)...))
	f.Fuzz(func(t *testing.T, raw []byte) {
		if decoded, err := layout.Decode(raw, "", binaryFactory); err == nil {
			frame, err := layout.Encode(decoded)
			if err != nil {
				t.Fatal(err)
			}

			if _, err := layout.Decode([]byte(frame), "", binaryFactory); err != nil {
				t.Fatal(err)
			}
		}
	})
}

type textPayload struct {
	Value string `json:"value"`
}

func (*textPayload) NodePayload() {}

func (p *textPayload) DecodeScalar(key, value string) bool {
	if key != "value" {
		return false
	}

	p.Value = value
	return true
}

func TestBinaryScalarOwnership(t *testing.T) {
	layout, err := CompileLayout([]byte(`[["commonmark.text",{"object":[["value","string"]]}]]`), textLayout)
	if err != nil {
		t.Fatal(err)
	}

	factory := func(string) Payload { return new(textPayload) }

	for _, value := range []string{"日", "<escaped>", ""} {
		text := NewNode("commonmark.text", Span{End: 3}, &textPayload{Value: value})
		doc, err := BuildDocument("日", factory, text)
		if err != nil {
			t.Fatal(err)
		}
		frame, err := layout.Encode(doc)
		if err != nil {
			t.Fatal(err)
		}
		input := []byte(frame)
		decoded, err := layout.Decode(input, "", factory)
		if err != nil {
			t.Fatal(err)
		}

		clear(input)
		node, _ := decoded.NodeAt(0)
		if _, ok := node.record().data.value.(scalar); !ok {
			t.Fatal("expected a scalar payload")
		}

		raw := node.PayloadJSON()
		raw[0] = '!'

		var payload textPayload
		if err := node.DecodePayload(&payload); err != nil || payload.Value != value {
			t.Fatalf("payload %q: %v", payload.Value, err)
		}

		payload.Value = "changed"
		if err := json.Unmarshal(node.PayloadJSON(), &payload); err != nil || payload.Value != value {
			t.Fatalf("exported payload %q: %v", payload.Value, err)
		}
	}
}
