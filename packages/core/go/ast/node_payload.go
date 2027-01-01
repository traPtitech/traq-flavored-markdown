package ast

import (
	"encoding/json"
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

func jsonValue(v any) any {
	switch data := v.(type) {
	case *contract.ObjectFields:
		fields := make(map[string]any, len(data.Values))

		for name, i := range data.Index {
			fields[name] = jsonValue(data.Values[i])
		}

		return fields
	case []any:
		items := make([]any, len(data))

		for i, item := range data {
			items[i] = jsonValue(item)
		}

		return items
	default:
		return v
	}
}

func (n Node) payloadType() reflect.Type {
	if !n.doc.IsValid() {
		return nil
	}

	return n.doc.payloadTypes[n.id]
}

type payloadPointer[T any] interface {
	*T
	Payload
}

// PayloadAs returns a detached payload, or nil when the registered type differs.
// Pass the value type T. Its pointer must implement Payload.
func (n Node) PayloadAs[T any, P payloadPointer[T]]() (*T, error) {
	if n.payloadType() != reflect.TypeFor[*T]() {
		return nil, nil
	}

	value := new(T)
	if err := n.record().data.decode(P(value)); err != nil {
		return nil, err
	}

	return value, nil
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
