package ast

import (
	"iter"
	"slices"
	"testing"
)

func TestPreorderViews(t *testing.T) {
	raw := []byte(`{"source":"xy","children":[{"kind":"a","span":{"start":0,"end":1},"data":{},"children":[{"kind":"b","span":{"start":0,"end":1},"data":{}}]},{"kind":"c","span":{"start":1,"end":2},"data":{}}]}`)
	d, err := DecodeDocument(raw, func(string) Payload { return &nestedPayload{} })
	if err != nil {
		t.Fatal(err)
	}

	if d.NodeCount() != 3 {
		t.Fatal(d.NodeCount())
	}

	for node := range d.Nodes() {
		indexed, ok := d.NodeAt(node.ID())
		if !ok || node != indexed || node.Kind() != string("abc"[node.ID()]) {
			t.Fatal(node)
		}
	}

	a, _ := d.NodeAt(0)
	b, _ := d.NodeAt(1)
	c, _ := d.NodeAt(2)
	if parent, ok := b.Parent(); !ok || parent != a {
		t.Fatal(parent)
	}

	if next, ok := a.NextSibling(); !ok || next != c || a.SubtreeEnd() != 2 {
		t.Fatal(next)
	}

	if _, ok := b.NextSibling(); ok {
		t.Fatal("escaped subtree")
	}

	if _, ok := c.Parent(); ok {
		t.Fatal("root has a parent")
	}

	if _, ok := d.NodeAt(3); ok {
		t.Fatal("out of range")
	}
}

func TestSubtreeNavigation(t *testing.T) {
	node := func(kind string, children ...NodeInput) NodeInput {
		return NewNode(kind, Span{}, &testPayload{}, children...)
	}

	doc, err := BuildDocument("", func(string) Payload { return &testPayload{} }, node("root", node("branch", node("leaf")), node("sibling")), node("outside"))
	if err != nil {
		t.Fatal(err)
	}

	root, ok := doc.FirstChild()
	if !ok || root.Kind() != "root" {
		t.Fatal(root)
	}

	if _, ok := new(Document).FirstChild(); ok {
		t.Fatal("unexpected root in empty document")
	}

	branch, ok := root.FirstChild()
	if !ok || branch.Kind() != "branch" {
		t.Fatal(branch)
	}

	leaf, ok := branch.FirstChild()
	if !ok || leaf.Kind() != "leaf" {
		t.Fatal(leaf)
	}

	sibling, ok := branch.NextSibling()
	if !ok || sibling.Kind() != "sibling" {
		t.Fatal(sibling)
	}

	if got := slices.Collect(root.Descendants()); !slices.Equal(got, []Node{branch, leaf, sibling}) {
		t.Fatalf("descendants: %v", got)
	}

	if got := slices.Collect(leaf.Ancestors()); !slices.Equal(got, []Node{branch, root}) {
		t.Fatalf("ancestors: %v", got)
	}

	for _, empty := range []Node{leaf, sibling, {}} {
		if _, ok := empty.FirstChild(); ok || len(slices.Collect(empty.Descendants())) != 0 {
			t.Fatal("leaf crossed a subtree boundary")
		}
	}

	for _, walk := range []iter.Seq[Node]{doc.Nodes(), root.Descendants(), leaf.Ancestors()} {
		count := 0

		for range walk {
			count++
			break
		}

		if count != 1 {
			t.Fatalf("stopped after %d nodes", count)
		}
	}
}
