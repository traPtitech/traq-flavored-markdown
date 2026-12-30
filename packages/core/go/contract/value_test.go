package contract

import (
	"math"
	"testing"
)

func TestBinaryUnsignedBounds(t *testing.T) {
	for _, value := range []any{float64(-1), math.Copysign(0, -1), 1.5, float64(256), math.Inf(1), math.NaN(), true, "1", nil} {
		dst := uint8(7)

		if err := Decode(Binary(value), &dst); err == nil || dst != 7 {
			t.Fatalf("invalid uint8 %v: dst=%d err=%v", value, dst, err)
		}
	}

	var dst uint32
	if err := Decode(Binary(float64(math.MaxUint32)), &dst); err != nil || dst != math.MaxUint32 {
		t.Fatalf("uint32 maximum: dst=%d err=%v", dst, err)
	}
}

func TestArrayDecodesDetachedNullableItems(t *testing.T) {
	decode := func(v Value, dst **string) error {
		return Nullable(v, dst, Decode[string])
	}

	for _, input := range []Value{JSON([]byte(`["one",null]`)), Binary([]any{"one", nil})} {
		var values []*string
		if err := Array(input, &values, decode); err != nil {
			t.Fatal(err)
		}

		*values[0] = "changed"
		var decoded []*string
		if err := Array(input, &decoded, decode); err != nil {
			t.Fatal(err)
		}

		if len(decoded) != 2 || *decoded[0] != "one" || decoded[1] != nil {
			t.Fatalf("invalid detached decoded: %v", decoded)
		}

		if err := Array(Binary([]any{"two", true}), &decoded, decode); err == nil || *decoded[0] != "one" {
			t.Fatal("failed array decoding must leave the destination intact")
		}
	}
}
