// Package contract supplies strict decoding primitives for generated wire contracts.
package contract

import (
	"bytes"
	"encoding/json"
	"fmt"
	"slices"
	"unicode/utf8"
)

func isNull(raw json.RawMessage) bool { return bytes.Equal(bytes.TrimSpace(raw), []byte("null")) }

// ObjectFields stores values in field order. Binary records share their layout index.
type ObjectFields struct {
	Index  map[string]int
	Values []any
}

func (o *ObjectFields) Lookup(name string) (any, bool) {
	index, ok := o.Index[name]
	if !ok || index < 0 || index >= len(o.Values) {
		return nil, false
	}

	return o.Values[index], true
}

// ObjectValue keeps the backing storage private to the decoder.
type ObjectValue struct{ fields *ObjectFields }

func (o ObjectValue) Lookup(name string) (Value, bool) {
	field, ok := o.fields.Lookup(name)
	return Value{field}, ok
}

func Object(v Value) (ObjectValue, error) {
	switch data := v.data.(type) {
	case json.RawMessage:
		fields, err := jsonObject(data)
		return ObjectValue{fields}, err
	case *ObjectFields:
		if data != nil && len(data.Index) == len(data.Values) {
			return ObjectValue{data}, nil
		}
	}

	return ObjectValue{}, fmt.Errorf("expected object")
}

func jsonObject(raw json.RawMessage) (*ObjectFields, error) {
	decoder := json.NewDecoder(bytes.NewReader(raw))
	token, err := decoder.Token()
	if err != nil {
		return nil, err
	}

	if token != json.Delim('{') {
		return nil, fmt.Errorf("expected object")
	}

	object := &ObjectFields{Index: make(map[string]int)}

	for decoder.More() {
		token, err := decoder.Token()
		if err != nil {
			return nil, err
		}

		name, ok := token.(string)
		if !ok {
			return nil, fmt.Errorf("expected field name")
		}

		if _, exists := object.Index[name]; exists {
			return nil, fmt.Errorf("duplicate field %q", name)
		}

		var field json.RawMessage
		if err := decoder.Decode(&field); err != nil {
			return nil, err
		}

		object.Index[name] = len(object.Values)
		object.Values = append(object.Values, field)
	}

	if _, err := decoder.Token(); err != nil {
		return nil, err
	}

	if len(bytes.TrimSpace(raw[decoder.InputOffset():])) != 0 {
		return nil, fmt.Errorf("trailing JSON data")
	}

	return object, nil
}

func Fields(object ObjectValue, names ...string) error {
	for name := range object.fields.Index {
		if !slices.Contains(names, name) {
			return fmt.Errorf("unknown field %q", name)
		}
	}

	return nil
}

func decodeJSON[T any](raw json.RawMessage, value *T) error {
	if isNull(raw) {
		return fmt.Errorf("unexpected null")
	}

	if text, ok := any(value).(*string); ok {
		return decodeString(raw, text)
	}

	return json.Unmarshal(raw, value)
}

// Check scalar strings only: nested objects and arrays retain one decoding pass.
func decodeString(raw json.RawMessage, value *string) error {
	if !utf8.Valid(raw) {
		return fmt.Errorf("invalid UTF-8")
	}

	if err := json.Unmarshal(raw, value); err != nil {
		return err
	}

	return validateUnicode(raw)
}

func Enum(value string, choices ...string) error {
	if slices.Contains(choices, value) {
		return nil
	}

	return fmt.Errorf("invalid enum value %q", value)
}

// NullableField distinguishes an omitted object member from an explicit null.
type NullableField[T any] struct {
	Present bool
	Value   *T
}

// IsZero allows encoding/json's omitzero tag to omit an absent member.
func (f NullableField[T]) IsZero() bool { return !f.Present && f.Value == nil }

// MarshalJSON serializes present values, including an explicit null.
func (f NullableField[T]) MarshalJSON() ([]byte, error) {
	return json.Marshal(f.Value)
}
