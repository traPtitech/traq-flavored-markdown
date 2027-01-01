package ast

import (
	"bytes"
	"encoding/json"
	"fmt"
	"reflect"

	"github.com/traPtitech/traq-flavored-markdown/packages/core/go/contract"
)

// decodeOwnedDocument validates payloads while constructing their immutable wire views.
func decodeOwnedDocument(raw []byte, factory func(string) Payload) (Document, error) {
	if len(raw) > maxPayloadBytes {
		return Document{}, limit("$", "json_bytes", maxPayloadBytes, uint64(len(raw)))
	}

	if err := contract.ValidateJSON(raw); err != nil {
		return Document{}, invalid("$", err.Error())
	}

	var wire struct {
		Source   *string         `json:"source"`
		Children json.RawMessage `json:"children"`
	}

	if err := strict(raw, &wire); err != nil {
		return Document{}, invalid("$", err.Error())
	}

	if wire.Source == nil || len(wire.Children) == 0 || bytes.Equal(wire.Children, []byte("null")) {
		return Document{}, invalid("$", "source and children are required")
	}

	if err := ValidateSource(*wire.Source); err != nil {
		return Document{}, err
	}

	state := decoder{records: []record{}, source: *wire.Source, factory: factory}
	_, err := state.decodeNodes(wire.Children, -1, Span{End: uint32(len(*wire.Source))}, 1, "$.children")
	if err != nil {
		return Document{}, err
	}

	return Document{&snapshot{frameData: frameData{source: *wire.Source, records: state.records}, payloadTypes: state.payloadTypes}}, nil
}

func (s *decoder) decodeNodes(raw json.RawMessage, parentID int, parent Span, depth int, path string) ([]nodeShape, error) {
	var items []json.RawMessage
	if err := json.Unmarshal(raw, &items); err != nil {
		return nil, invalid(path, err.Error())
	}

	if err := s.count(len(items), depth, path); err != nil {
		return nil, err
	}

	nodes := make([]nodeShape, len(items))
	end := parent.Start

	for i, raw := range items {
		at := fmt.Sprintf("%s[%d]", path, i)

		var wire struct {
			Kind *string `json:"kind"`
			Span *struct {
				Start *uint32 `json:"start"`
				End   *uint32 `json:"end"`
			} `json:"span"`
			Data     any             `json:"data"`
			Children json.RawMessage `json:"children"`
		}

		if err := strict(raw, &wire); err != nil {
			return nil, invalid(at, err.Error())
		}

		if wire.Kind == nil || wire.Span == nil || wire.Span.Start == nil || wire.Span.End == nil || wire.Data == nil {
			return nil, invalid(at, "kind, span.start, span.end and data are required")
		}

		span := Span{Start: *wire.Span.Start, End: *wire.Span.End}
		if err := s.span(span, parent, end, at); err != nil {
			return nil, err
		}

		end = span.End

		id := len(s.records)
		payload, err := s.push(parentID, *wire.Kind, span, payloadData{value: fixtureValue(wire.Data)}, at)
		if err != nil {
			return nil, err
		}

		var children []nodeShape

		if len(wire.Children) > 0 {
			if bytes.Equal(wire.Children, []byte("null")) {
				return nil, invalid(at+".children", "children must be an array")
			}

			var err error
			children, err = s.decodeNodes(wire.Children, id, span, depth+1, at+".children")
			if err != nil {
				return nil, err
			}
		}

		nodes[i], err = s.close(id, payload, children, at)
		if err != nil {
			return nil, err
		}
	}

	return nodes, nil
}

func (s *decoder) count(n, depth int, path string) error {
	if depth > maxDocumentDepth && n > 0 {
		return limit(path, "depth", maxDocumentDepth, uint64(depth))
	}

	if n > maxDocumentNodes-len(s.records) {
		return limit(path, "nodes", maxDocumentNodes, uint64(len(s.records))+uint64(n))
	}

	return nil
}

type decoder struct {
	records      recordTable
	payloadTypes []reflect.Type
	source       string
	factory      func(string) Payload
}

func (s *decoder) push(parent int, kind string, span Span, data payloadData, path string) (boundPayload, error) {
	node := record{parent: parent, kind: kind, span: span, data: data}
	payload, err := s.records.bindNode(s.factory, node, path)
	if err != nil {
		return boundPayload{}, err
	}

	s.records = append(s.records, node)
	s.payloadTypes = append(s.payloadTypes, reflect.TypeOf(payload.data))
	return payload, nil
}

func (s *decoder) close(id int, payload boundPayload, children []nodeShape, path string) (nodeShape, error) {
	s.records[id].end = len(s.records)
	return s.records[id].shape(payload, children, path)
}

func (s *decoder) span(span, parent Span, end uint32, path string) error {
	if !validSpan(s.source, span, parent, end) {
		return invalidSpan(span, path)
	}

	return nil
}

func fixtureValue(v any) any {
	switch data := v.(type) {
	case map[string]any:
		fields := &contract.ObjectFields{Index: make(map[string]int, len(data)), Values: make([]any, 0, len(data))}

		for name, item := range data {
			fields.Index[name] = len(fields.Values)
			fields.Values = append(fields.Values, fixtureValue(item))
		}

		return fields
	case []any:
		for i, item := range data {
			data[i] = fixtureValue(item)
		}
	}

	return v
}
