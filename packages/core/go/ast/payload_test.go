package ast

import (
	"fmt"
	"reflect"
	"unicode/utf8"
)

const maxPayloadDepth = 128

func validStrings(v reflect.Value, seen map[uintptr]bool, depth int, payloadBytes *int) error {
	if !v.IsValid() {
		return nil
	}

	if depth > maxPayloadDepth {
		return limit("", "payload_depth", maxPayloadDepth, uint64(depth))
	}

	if *payloadBytes >= maxPayloadBytes {
		return limit("", "payload_bytes", maxPayloadBytes, uint64(*payloadBytes)+1)
	}

	*payloadBytes++

	switch v.Kind() {
	case reflect.String:
		if v.Len() > maxPayloadBytes-*payloadBytes {
			return limit("", "payload_bytes", maxPayloadBytes, uint64(*payloadBytes)+uint64(v.Len()))
		}

		*payloadBytes += v.Len()

		if !utf8.ValidString(v.String()) {
			return invalidUTF8("", "invalid UTF-8 string")
		}

	case reflect.Interface:
		if !v.IsNil() {
			return validStrings(v.Elem(), seen, depth+1, payloadBytes)
		}

	case reflect.Pointer:
		if !v.IsNil() {
			id := v.Pointer()
			if seen[id] {
				return fmt.Errorf("cyclic payload")
			}

			seen[id] = true
			defer delete(seen, id)
			return validStrings(v.Elem(), seen, depth+1, payloadBytes)
		}

	case reflect.Struct:
		for i := 0; i < v.NumField(); i++ {
			if err := validStrings(v.Field(i), seen, depth+1, payloadBytes); err != nil {
				return err
			}
		}

	case reflect.Slice, reflect.Array:
		if v.Len() > maxPayloadBytes-*payloadBytes {
			return limit("", "payload_bytes", maxPayloadBytes, uint64(*payloadBytes)+uint64(v.Len()))
		}

		for i := 0; i < v.Len(); i++ {
			if err := validStrings(v.Index(i), seen, depth+1, payloadBytes); err != nil {
				return err
			}
		}

	case reflect.Map:
		if v.Len() > maxPayloadBytes-*payloadBytes {
			return limit("", "payload_bytes", maxPayloadBytes, uint64(*payloadBytes)+uint64(v.Len()))
		}

		iterator := v.MapRange()

		for iterator.Next() {
			if err := validStrings(iterator.Key(), seen, depth+1, payloadBytes); err != nil {
				return err
			}

			if err := validStrings(iterator.Value(), seen, depth+1, payloadBytes); err != nil {
				return err
			}
		}
	}

	return nil
}
