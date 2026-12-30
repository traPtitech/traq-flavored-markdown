package ast

import (
	"encoding/json"
	"iter"
	"reflect"

	"github.com/traPtitech/traq-flavored-markdown/packages/core/go/contract"
)

// Empty objects and single strings need no field map on the common path.
type scalar struct{ key, value string }

type payloadData struct{ value any }

func (d payloadData) expanded() any {
	s, ok := d.value.(scalar)
	if !ok {
		return d.value
	}

	if s.key == "" {
		return &contract.ObjectFields{}
	}

	return &contract.ObjectFields{Index: map[string]int{s.key: 0}, Values: []any{s.value}}
}

func (d payloadData) decode(output Payload) error {
	if s, ok := d.value.(scalar); ok {
		if dst, ok := output.(interface{ DecodeScalar(key, value string) bool }); ok {
			if !dst.DecodeScalar(s.key, s.value) {
				return malformed
			}

			return nil
		}
	}

	if dst, ok := output.(contract.Decoder); ok {
		return dst.DecodeContract(contract.Binary(d.expanded()))
	}

	// Custom hosts may define their payload entirely through UnmarshalJSON.
	raw, err := json.Marshal(jsonValue(d.expanded()))
	if err != nil {
		return err
	}

	return json.Unmarshal(raw, output)
}

// View exposes a validated tree shared by the document and its syntax records.
type View interface {
	Source() string
	Children() []Node
	Nodes() iter.Seq[Node]
	NodeCount() int
	NodeAt(int) (Node, bool)
	IsValid() bool
	tree() *Document
}

func (d *Document) tree() *Document { return d }

// Document owns a validated preorder table.
// The zero value is not a validated document.
type Document struct {
	source       string
	records      recordTable
	payloadTypes []reflect.Type
	transfer     encodedFrame
}

// Node is a read-only view into an owned document. Payload decoding produces a
// detached value so callers cannot mutate the document through nested payloads.
type Node struct {
	doc *Document
	id  int
}

type recordTable []record

type record struct {
	parent, end int
	kind        string
	span        Span
	data        payloadData
}

func (n Node) record() record {
	if n.doc == nil {
		return record{}
	}

	return n.doc.records[n.id]
}

func (n Node) payloadType() reflect.Type {
	if n.doc == nil {
		return nil
	}

	return n.doc.payloadTypes[n.id]
}

// ID is the preorder index shared with syntax records.
func (n Node) ID() int { return n.id }

// SubtreeEnd is the exclusive preorder bound of this subtree.
func (n Node) SubtreeEnd() int { return n.record().end }

func (n Node) Parent() (Node, bool) { return n.doc.NodeAt(n.record().parent) }

func (n Node) NextSibling() (Node, bool) {
	next, ok := n.doc.NodeAt(n.SubtreeEnd())
	if !ok || next.record().parent != n.record().parent {
		return Node{}, false
	}

	return next, true
}

func (d *Document) NodeCount() int {
	if d == nil {
		return 0
	}

	return len(d.records)
}

func (d *Document) NodeAt(id int) (Node, bool) {
	if id < 0 || id >= d.NodeCount() {
		return Node{}, false
	}

	return Node{d, id}, true
}

func (d *Document) Nodes() iter.Seq[Node] {
	return func(yield func(Node) bool) {
		for i := 0; i < d.NodeCount(); i++ {
			if !yield(Node{d, i}) {
				return
			}
		}
	}
}

func (d *Document) rangeNodes(start, end int) []Node {
	var nodes []Node

	for id := start; id < end; id = d.records[id].end {
		nodes = append(nodes, Node{d, id})
	}

	return nodes
}

// Kind returns the canonical wire kind.
func (n Node) Kind() string { return n.record().kind }

// Span returns the node's source byte range.
func (n Node) Span() Span { return n.record().span }

// Children returns a copy of the child list.
func (n Node) Children() []Node { return n.doc.rangeNodes(n.id+1, n.SubtreeEnd()) }

// PayloadAs reads the payload into a detached value if T matches the registered type.
func PayloadAs[T any](node Node) (T, bool, error) {
	var value T
	out, ok := any(&value).(Payload)
	if !ok || reflect.TypeOf(out) != node.payloadType() {
		return value, false, nil
	}

	err := node.DecodePayload(out)
	return value, err == nil, err
}

// DecodePayload decodes a detached value of the node's registered payload type.
func (n Node) DecodePayload(output Payload) error {
	if expected := n.payloadType(); expected == nil || reflect.TypeOf(output) != expected {
		return invalid("$.data", "payload type does not match "+n.record().kind)
	}

	if nilValue(reflect.ValueOf(output)) {
		return invalid("$.data", "payload output is nil")
	}

	return n.record().data.decode(output)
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

	return d.rangeNodes(0, len(d.records))
}

func (d *Document) IsValid() bool { return d != nil && d.records != nil }

func nilValue(v reflect.Value) bool {
	switch v.Kind() {
	case reflect.Pointer, reflect.Interface, reflect.Map, reflect.Slice:
		return v.IsNil()
	}

	return false
}
