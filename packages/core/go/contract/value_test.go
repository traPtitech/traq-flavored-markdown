package contract

import (
	"encoding/json"
	"math"
	"testing"
)

func TestBinaryFloatsMustBeFinite(t *testing.T) {
	for _, value := range []float64{math.NaN(), math.Inf(1), math.Inf(-1)} {
		dst := 7.0

		if err := Decode(Binary(value), &dst); err == nil || dst != 7 {
			t.Fatalf("invalid float64 %v: dst=%v err=%v", value, dst, err)
		}
	}

	for _, value := range []float64{math.Copysign(0, -1), math.MaxFloat64} {
		var dst float64
		if err := Decode(Binary(value), &dst); err != nil || math.Float64bits(dst) != math.Float64bits(value) {
			t.Fatalf("finite float64 %v: dst=%v err=%v", value, dst, err)
		}
	}
}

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

func TestUint8ArrayWireFormat(t *testing.T) {
	for _, input := range []string{"[]", "[0,1,255]"} {
		var values Uint8Array
		if err := json.Unmarshal([]byte(input), &values); err != nil {
			t.Fatal(err)
		}

		raw, err := json.Marshal(values)
		if err != nil || string(raw) != input {
			t.Errorf("round trip %s: %s %v", input, raw, err)
		}
	}

	values := Uint8Array{7}
	for _, input := range []string{`"AQ=="`, "[null]", "[0,256]", "null"} {
		if json.Unmarshal([]byte(input), &values) == nil || len(values) != 1 || values[0] != 7 {
			t.Errorf("invalid array %s: %v", input, values)
		}
	}

	if err := Array(Binary([]any{float64(255)}), &values, Decode[uint8]); err != nil || len(values) != 1 || values[0] != 255 {
		t.Fatalf("binary array: %v %v", values, err)
	}
}
