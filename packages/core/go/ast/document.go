package ast

import (
	"bytes"
	"encoding/json"
	"fmt"
	"reflect"
	"slices"
)

// Document owns a validated tree and its wire snapshot. Use ToMutable to edit it.
// The zero value is not a validated document.
type Document struct {
	source   string
	children []Node
	json     string
	factory  func(string) Payload
}

// Node is a read-only view into an owned document. Payload decoding produces a
// detached value so callers cannot mutate the document through nested payloads.
type Node struct {
	kind        string
	span        Span
	data        json.RawMessage
	payloadType reflect.Type
	children    []Node
}

// Kind returns the canonical wire kind.
func (n Node) Kind() string { return n.kind }

// Span returns the node's source byte range.
func (n Node) Span() Span { return n.span }

// Children returns a copy of the child list.
func (n Node) Children() []Node { return slices.Clone(n.children) }

// PayloadJSON returns a copy of the wire payload.
func (n Node) PayloadJSON() []byte { return bytes.Clone(n.data) }

// DecodePayload decodes a detached value of the node's registered payload type.
func (n Node) DecodePayload(output Payload) error {
	if n.payloadType == nil || reflect.TypeOf(output) != n.payloadType {
		return invalid("$.data", "payload type does not match "+n.kind)
	}

	if nilValue(reflect.ValueOf(output)) {
		return invalid("$.data", "payload output is nil")
	}

	return json.Unmarshal(n.PayloadJSON(), output)
}

func (d *Document) Source() string {
	if d == nil {
		return ""
	}

	return d.source
}

func (d *Document) Children() []Node {
	if d == nil {
		return nil
	}

	return slices.Clone(d.children)
}

func (d *Document) JSON() []byte {
	if d == nil {
		return nil
	}

	return []byte(d.json)
}
func (d *Document) IsValid() bool { return d != nil && d.json != "" }

func (d *Document) MarshalJSON() ([]byte, error) {
	if !d.IsValid() {
		return nil, invalid("$", "document is required")
	}

	return d.JSON(), nil
}

// ToMutable explicitly creates an independent editing draft using its schema.
func (d *Document) ToMutable() (*MutableDocument, error) {
	if !d.IsValid() {
		return nil, invalid("$", "document is required")
	}

	children, err := mutableNodes(d.children, d.factory, "$.children")
	if err != nil {
		return nil, err
	}

	return &MutableDocument{Source: d.source, Children: children}, nil
}

// DecodeDocument validates once and owns both the semantic tree and wire bytes.
func DecodeDocument(raw []byte, factory func(string) Payload) (*Document, error) {
	return decodeOwnedDocument(bytes.Clone(raw), factory)
}

// JSONText shares the immutable wire snapshot with repeated transport calls.
func (d *Document) JSONText() string {
	if d == nil {
		return ""
	}

	return d.json
}

func mutableNodes(nodes []Node, factory func(string) Payload, path string) ([]MutableNode, error) {
	result := make([]MutableNode, len(nodes))

	for i, node := range nodes {
		at := fmt.Sprintf("%s[%d]", path, i)
		payload := factory(node.kind)
		if payload == nil {
			return nil, invalid(at+".kind", "unsupported node: "+node.kind)
		}

		if err := node.DecodePayload(payload); err != nil {
			return nil, invalid(at+".data", err.Error())
		}

		children, err := mutableNodes(node.children, factory, at+".children")
		if err != nil {
			return nil, err
		}

		result[i] = MutableNode{Kind: node.kind, Span: node.span, Data: payload, Children: children}
		if err := validateStructure(&result[i], at); err != nil {
			return nil, err
		}
	}

	return result, nil
}
