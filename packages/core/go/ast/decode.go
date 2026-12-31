package ast

import (
	"fmt"
	"reflect"
	"slices"
)

func (table recordTable) nodeError(id int, err error) error {
	return atNode(err, id, func(i int) int { return table[i].end })
}

func (table recordTable) bindingError(id int, err error) error {
	return table.fieldError(id, table[id].span, err)
}

// A decoder can fail before the current record has been appended.
func (table recordTable) fieldError(id int, span Span, err error) error {
	detail, ok := err.(*ValidationError)
	if !ok {
		return err
	}

	detail.Path = fmt.Sprintf("$.nodes[%d]%s", id, detail.Path)

	if detail.Span == nil {
		detail.Span = &span
	}

	return table.nodeError(id, detail)
}

// Bindings are per host. The checked preorder table can be shared by multiple
// factories without exposing their payloads or mutating the original frame.
func (table recordTable) bind(factory func(string) Payload) ([]reflect.Type, error) {
	if factory == nil {
		return nil, malformed
	}

	types := make([]reflect.Type, len(table))
	_, err := table.bindChildren(factory, types, 0, len(table))
	if err != nil {
		return nil, err
	}

	return types, nil
}

func (table recordTable) bindChildren(factory func(string) Payload, types []reflect.Type, start, end int) ([]nodeShape, error) {
	var shapes []nodeShape

	for id := start; id < end; id = table[id].end {
		node := table[id]
		payload, err := table.bindNode(factory, node, "")
		if err != nil {
			return nil, table.bindingError(id, err)
		}

		types[id] = reflect.TypeOf(payload.data)
		children, err := table.bindChildren(factory, types, id+1, node.end)
		if err != nil {
			return nil, err
		}

		shape, err := node.shape(payload, children, "")
		if err != nil {
			return nil, table.bindingError(id, err)
		}

		if node.parent >= 0 {
			shapes = append(shapes, shape)
		}
	}

	return shapes, nil
}

func (table recordTable) bindNode(factory func(string) Payload, node record, path string) (boundPayload, error) {
	kind, span := node.kind, node.span
	if factory == nil {
		return boundPayload{}, invalid(path+".kind", "node factory is required")
	}

	payload := factory(kind)
	if payload == nil || nilValue(reflect.ValueOf(payload)) {
		return boundPayload{}, &ValidationError{Path: path + ".kind", Message: "unsupported node: " + kind, Span: &span}
	}

	if err := node.data.decode(payload); err != nil {
		return boundPayload{}, &ValidationError{Path: path + ".data", Message: err.Error(), cause: err}
	}

	if named, ok := payload.(interface{ NodeKind() string }); ok && named.NodeKind() != kind {
		return boundPayload{}, invalid(path+".kind", "payload kind mismatch")
	}

	bound := bindPayload(payload)

	if parents := bound.structure.Parents; parents != nil {
		if node.parent < 0 {
			return boundPayload{}, &ValidationError{Path: path + ".kind", Message: kind + " requires a parent", Span: &span}
		}

		if actual := table[node.parent].kind; !slices.Contains(parents, actual) {
			return boundPayload{}, &ValidationError{Path: path + ".kind", Message: "invalid parent " + actual + " for " + kind, Span: &span}
		}
	}

	return bound, nil
}

func (node record) shape(payload boundPayload, children []nodeShape, path string) (nodeShape, error) {
	if err := payload.validateChildren(node.span, children, path); err != nil {
		return nodeShape{}, err
	}

	return nodeShape{kind: node.kind, role: payload.structure.Role, children: len(children)}, nil
}

func validSpan(source string, span, parent Span, previousEnd uint32) bool {
	return span.Start <= span.End && span.Start >= parent.Start && span.End <= parent.End &&
		span.Start >= previousEnd && IsBoundary(source, span.Start) && IsBoundary(source, span.End)
}

func invalidSpan(span Span, path string) error {
	return &ValidationError{Path: path + ".span", Message: "span is outside its parent, overlaps a sibling, or splits UTF-8", Span: &span}
}
