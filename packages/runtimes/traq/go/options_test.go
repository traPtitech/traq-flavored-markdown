package traqruntime

import (
	"encoding/json"
	"testing"
)

func TestPlainTextOptionsRoundTrip(t *testing.T) {
	const origin = "https://q.example.test"
	for _, test := range []struct {
		option WhitespacePolicy
		want   WhitespacePolicy
	}{
		{"", WhitespacePolicyCollapse},
		{WhitespacePolicyPreserve, WhitespacePolicyPreserve},
	} {
		raw, err := json.Marshal(PlainTextRendererOptions{Origin: origin, Whitespace: test.option})
		if err != nil {
			t.Fatal(err)
		}

		var decoded PlainTextRendererOptions
		if err := json.Unmarshal(raw, &decoded); err != nil {
			t.Fatal(err)
		}

		if decoded.Origin != origin || decoded.Whitespace != test.want {
			t.Fatalf("unexpected options %+v: %s", decoded, raw)
		}
	}
}
