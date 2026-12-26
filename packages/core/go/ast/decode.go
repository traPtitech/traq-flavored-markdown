package ast

import (
	"reflect"
	"slices"
)

func (s *decoder) push(parent int, kind string, span Span, data payloadData, path string) (boundPayload, error) {
	if s.factory == nil {
		return boundPayload{}, invalid(path+".kind", "node factory is required")
	}

	payload := s.factory(kind)
	if payload == nil || nilValue(reflect.ValueOf(payload)) {
		return boundPayload{}, &ValidationError{Path: path + ".kind", Message: "unsupported node: " + kind, Span: &span}
	}

	if err := data.decode(payload); err != nil {
		return boundPayload{}, invalid(path+".data", err.Error())
	}

	if named, ok := payload.(interface{ NodeKind() string }); ok && named.NodeKind() != kind {
		return boundPayload{}, invalid(path+".kind", "payload kind mismatch")
	}

	bound := bindPayload(payload)

	if parents := bound.structure.Parents; parents != nil {
		if parent < 0 {
			return boundPayload{}, &ValidationError{Path: path + ".kind", Message: kind + " requires a parent", Span: &span}
		}

		if actual := s.records[parent].kind; !slices.Contains(parents, actual) {
			return boundPayload{}, &ValidationError{Path: path + ".kind", Message: "invalid parent " + actual + " for " + kind, Span: &span}
		}
	}

	s.records = append(s.records, record{parent: parent, kind: kind, span: span, data: data, payloadType: reflect.TypeOf(payload)})
	return bound, nil
}

func (s *decoder) close(id int, payload boundPayload, children []nodeShape, path string) (nodeShape, error) {
	node := &s.records[id]
	if err := payload.validateChildren(node.span, children, path); err != nil {
		return nodeShape{}, err
	}

	node.end = len(s.records)
	return nodeShape{kind: node.kind, role: payload.structure.Role, children: len(children)}, nil
}

type decoder struct {
	records []record
	source  string
	factory func(string) Payload
}

func validSpan(source string, span, parent Span, previousEnd uint32) bool {
	return span.Start <= span.End && span.Start >= parent.Start && span.End <= parent.End &&
		span.Start >= previousEnd && IsBoundary(source, span.Start) && IsBoundary(source, span.End)
}

func invalidSpan(span Span, path string) error {
	return &ValidationError{Path: path + ".span", Message: "span is outside its parent, overlaps a sibling, or splits UTF-8", Span: &span}
}

func (s *decoder) span(span, parent Span, end uint32, path string) error {
	if !validSpan(s.source, span, parent, end) {
		return invalidSpan(span, path)
	}

	return nil
}
