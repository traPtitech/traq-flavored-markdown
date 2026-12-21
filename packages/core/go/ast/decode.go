package ast

import "reflect"

func (s *decoder) push(parent int, kind string, span Span, data payloadData, path string) (Payload, error) {
	if s.factory == nil {
		return nil, invalid(path+".kind", "node factory is required")
	}

	payload := s.factory(kind)
	if payload == nil || nilValue(reflect.ValueOf(payload)) {
		return nil, invalid(path+".kind", "unsupported node: "+kind)
	}

	if err := data.decode(payload); err != nil {
		return nil, invalid(path+".data", err.Error())
	}

	if named, ok := payload.(interface{ NodeKind() string }); ok && named.NodeKind() != kind {
		return nil, invalid(path+".kind", "payload kind mismatch")
	}

	s.records = append(s.records, record{parent: parent, kind: kind, span: span, data: data, payloadType: reflect.TypeOf(payload)})
	return payload, nil
}

func (s *decoder) close(id int, payload Payload, children []nodeShape, path string) (nodeShape, error) {
	node := &s.records[id]
	if err := validateChildStructure(payload, node.span, children, path); err != nil {
		return nodeShape{}, err
	}

	node.end = len(s.records)
	return shapeOf(node.kind, payload, len(children)), nil
}

type decoder struct {
	records []record
	source  string
	factory func(string) Payload
}

func (s *decoder) span(span, parent Span, end uint32, path string) error {
	if span.Start > span.End || span.Start < parent.Start || span.End > parent.End || span.Start < end || !IsBoundary(s.source, span.Start) || !IsBoundary(s.source, span.End) {
		return &ValidationError{Path: path + ".span", Message: "span is outside its parent, overlaps a sibling, or splits UTF-8", Span: &span}
	}

	return nil
}
