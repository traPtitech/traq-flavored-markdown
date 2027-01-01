package ast

import (
	"encoding/json"
	"errors"
	"fmt"
	"reflect"
	"slices"

	"github.com/traPtitech/traq-flavored-markdown/packages/core/go/contract"
)

// NodeInput describes one subtree for BuildDocument.
type NodeInput struct {
	kind     string
	span     Span
	data     Payload
	children []NodeInput
}

// NewNode captures the child order. BuildDocument snapshots the payload.
func NewNode(kind string, span Span, data Payload, children ...NodeInput) NodeInput {
	return NodeInput{kind: kind, span: span, data: data, children: slices.Clone(children)}
}

// BuildDocument validates the roots and stores an independent preorder table.
func BuildDocument(source string, factory func(string) Payload, roots ...NodeInput) (Document, error) {
	if err := ValidateSource(source); err != nil {
		return Document{}, err
	}

	builder := documentBuilder{
		decoder:            decoder{records: []record{}, source: source, factory: factory},
		activePointers:     make(map[uintptr]bool),
		remainingJSONBytes: maxPayloadBytes,
	}

	bounds := Span{End: uint32(len(source))}
	if _, err := builder.appendNodes(roots, -1, bounds, 1, "$.children"); err != nil {
		return Document{}, err
	}

	return Document{&snapshot{frameData: frameData{source: source, records: builder.records}, payloadTypes: builder.payloadTypes}}, nil
}

type documentBuilder struct {
	decoder
	activePointers     map[uintptr]bool
	payloadBytes       int
	remainingJSONBytes int
}

func (b *documentBuilder) appendNodes(nodes []NodeInput, parentID int, parent Span, depth int, path string) ([]nodeShape, error) {
	if err := b.count(len(nodes), depth, path); err != nil {
		return nil, err
	}

	shapes := make([]nodeShape, len(nodes))
	end := parent.Start

	for i, node := range nodes {
		at := fmt.Sprintf("%s[%d]", path, i)
		if err := b.span(node.span, parent, end, at); err != nil {
			return nil, err
		}

		end = node.span.End
		data, err := b.snapshotPayload(node.data, at+".data")
		if err != nil {
			return nil, err
		}

		if named, ok := node.data.(interface{ NodeKind() string }); ok && named.NodeKind() != node.kind {
			return nil, invalid(at+".kind", "payload kind mismatch")
		}

		id := len(b.records)
		payload, err := b.push(parentID, node.kind, node.span, data, at)
		if err != nil {
			return nil, err
		}

		children, err := b.appendNodes(node.children, id, node.span, depth+1, at+".children")
		if err != nil {
			return nil, err
		}

		shapes[i], err = b.close(id, payload, children, at)
		if err != nil {
			return nil, err
		}
	}

	return shapes, nil
}

func (b *documentBuilder) snapshotPayload(data Payload, path string) (payloadData, error) {
	value := reflect.ValueOf(data)
	if data == nil || nilValue(value) {
		return payloadData{}, invalid(path, "data is required")
	}

	// Check strings before encoding/json replaces invalid UTF-8.
	if err := validStrings(value, b.activePointers, 0, &b.payloadBytes); err != nil {
		var typed *ValidationError
		if errors.As(err, &typed) {
			withPath := *typed
			withPath.Path = path
			return payloadData{}, &withPath
		}

		return payloadData{}, invalid(path, err.Error())
	}

	raw, err := json.Marshal(data)
	if err != nil {
		return payloadData{}, invalid(path, err.Error())
	}

	b.remainingJSONBytes -= len(raw)
	if b.remainingJSONBytes < 0 {
		return payloadData{}, limit(path, "payload_bytes", maxPayloadBytes, uint64(maxPayloadBytes-b.remainingJSONBytes))
	}

	if string(raw) == "null" || contract.ValidateJSON(raw) != nil {
		return payloadData{}, invalid(path, "invalid payload")
	}

	var snapshot any
	if err := json.Unmarshal(raw, &snapshot); err != nil {
		return payloadData{}, invalid(path, err.Error())
	}

	return payloadData{value: fixtureValue(snapshot)}, nil
}
