package contract

import (
	"encoding/json"
	"fmt"
	"math"
)

// Value exposes read-only access to a borrowed JSON or binary contract value.
// Generated decoders always build detached destinations.
type Value struct{ data any }

func JSON(raw []byte) Value { return Value{json.RawMessage(raw)} }

// Binary borrows a validated layout value. All TFMB numbers fit in float64.
func Binary(data any) Value { return Value{data} }

type Decoder interface {
	DecodeContract(Value) error
}

func (v Value) isNull() bool {
	if raw, ok := v.data.(json.RawMessage); ok {
		return isNull(raw)
	}

	return v.data == nil
}

func Decode[T any](v Value, value *T) error {
	if raw, ok := v.data.(json.RawMessage); ok {
		return decodeJSON(raw, value)
	}

	if v.data == nil {
		return fmt.Errorf("unexpected null")
	}

	switch dst := any(value).(type) {
	case Decoder:
		return dst.DecodeContract(v)
	case *string:
		return scalar(v, dst)
	case *bool:
		return scalar(v, dst)
	case *float64:
		n, ok := v.finiteNumber()
		if !ok {
			return fmt.Errorf("expected finite float64")
		}

		*dst = n
		return nil
	case *uint8:
		return unsigned(v, dst)
	case *uint16:
		return unsigned(v, dst)
	case *uint32:
		return unsigned(v, dst)
	default:
		return fmt.Errorf("unsupported binary destination %T", value)
	}
}

func scalar[T string | bool](v Value, dst *T) error {
	n, ok := v.data.(T)
	if !ok {
		return fmt.Errorf("expected %T", *dst)
	}

	*dst = n
	return nil
}

func (v Value) finiteNumber() (float64, bool) {
	n, ok := v.data.(float64)
	return n, ok && !math.IsNaN(n) && !math.IsInf(n, 0)
}

func unsigned[T uint8 | uint16 | uint32](v Value, dst *T) error {
	n, ok := v.finiteNumber()
	if !ok || math.Signbit(n) || n > float64(^T(0)) || math.Trunc(n) != n {
		return fmt.Errorf("expected %T", *dst)
	}

	*dst = T(n)
	return nil
}

func Nullable[T any](v Value, value **T, decode func(Value, *T) error) error {
	if v.isNull() {
		*value = nil
		return nil
	}

	var decoded T
	if err := decode(v, &decoded); err != nil {
		return err
	}

	*value = &decoded
	return nil
}

func Array[T any, S ~[]T](v Value, value *S, decode func(Value, *T) error) error {
	switch data := v.data.(type) {
	case json.RawMessage:
		var items []json.RawMessage
		if err := json.Unmarshal(data, &items); err != nil {
			return err
		}

		return decodeItems(items, value, decode)
	case []any:
		return decodeItems(data, value, decode)
	default:
		return fmt.Errorf("expected array")
	}
}

func decodeItems[T, E any, S ~[]T](items []E, value *S, decode func(Value, *T) error) error {
	if items == nil {
		return fmt.Errorf("expected array")
	}

	decoded := make([]T, len(items))

	for index, item := range items {
		if err := decode(Value{item}, &decoded[index]); err != nil {
			return fmt.Errorf("item %d: %w", index, err)
		}
	}

	*value = decoded
	return nil
}
