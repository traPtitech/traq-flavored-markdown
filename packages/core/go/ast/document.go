package ast

import (
	"iter"
	"reflect"
)

// View exposes a validated tree shared by the document and its syntax records.
type View interface {
	Source() string
	FirstChild() (Node, bool)
	Children() []Node
	Nodes() iter.Seq[Node]
	NodeCount() int
	NodeAt(int) (Node, bool)
	IsValid() bool
	tree() Document
}

func (d Document) tree() Document { return d }

// Document is a copyable handle to a validated preorder table.
// Copies, nodes and iterators share the same immutable snapshot.
type Document struct{ *snapshot }

type snapshot struct {
	frameData
	payloadTypes []reflect.Type
}

type frameData struct {
	source   string
	records  recordTable
	transfer encodedFrame
}

// Node is a read-only view into an owned document. Payload decoding produces a
// detached value so callers cannot mutate the document through nested payloads.
type Node struct {
	doc Document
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
	if !n.doc.IsValid() {
		return record{}
	}

	return n.doc.records[n.id]
}

// ID is the preorder index shared with syntax records.
func (n Node) ID() int { return n.id }

// SubtreeEnd is the exclusive preorder bound of this subtree.
func (n Node) SubtreeEnd() int { return n.record().end }

func (n Node) Parent() (Node, bool) { return n.doc.NodeAt(n.record().parent) }

// FirstChild returns the first direct child in source order.
func (n Node) FirstChild() (Node, bool) {
	if n.id+1 >= n.SubtreeEnd() {
		return Node{}, false
	}

	return Node{n.doc, n.id + 1}, true
}

// Ancestors visits enclosing nodes from the immediate parent outwards.
func (n Node) Ancestors() iter.Seq[Node] {
	return func(yield func(Node) bool) {
		for parent, ok := n.Parent(); ok; parent, ok = parent.Parent() {
			if !yield(parent) {
				return
			}
		}
	}
}

// Descendants visits all nodes below n in preorder.
func (n Node) Descendants() iter.Seq[Node] {
	return n.doc.preorder(n.id+1, n.SubtreeEnd())
}

func (n Node) NextSibling() (Node, bool) {
	next, ok := n.doc.NodeAt(n.SubtreeEnd())
	if !ok || next.record().parent != n.record().parent {
		return Node{}, false
	}

	return next, true
}

func (d Document) NodeCount() int {
	if !d.IsValid() {
		return 0
	}

	return len(d.records)
}

func (d Document) NodeAt(id int) (Node, bool) {
	if id < 0 || id >= d.NodeCount() {
		return Node{}, false
	}

	return Node{d, id}, true
}

// Nodes visits all document nodes in preorder.
func (d Document) Nodes() iter.Seq[Node] {
	return d.preorder(0, d.NodeCount())
}

func (d Document) preorder(start, end int) iter.Seq[Node] {
	return func(yield func(Node) bool) {
		for i := start; i < end; i++ {
			if !yield(Node{d, i}) {
				return
			}
		}
	}
}

func (d Document) collectSiblings(start, end int) []Node {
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
func (n Node) Children() []Node { return n.doc.collectSiblings(n.id+1, n.SubtreeEnd()) }

func (d Document) Source() string {
	if !d.IsValid() {
		return ""
	}

	return d.source
}

// FirstChild returns the first top-level node.
func (d Document) FirstChild() (Node, bool) { return d.NodeAt(0) }

func (d Document) Children() []Node {
	if !d.IsValid() {
		return nil
	}

	return d.collectSiblings(0, len(d.records))
}

func (d Document) IsValid() bool { return d.snapshot != nil }

func nilValue(v reflect.Value) bool {
	switch v.Kind() {
	case reflect.Pointer, reflect.Interface, reflect.Map, reflect.Slice:
		return v.IsNil()
	}

	return false
}
