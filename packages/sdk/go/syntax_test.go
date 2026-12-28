package markdown

import (
	"encoding/json"
	"testing"
)

func TestMarkerFieldsBelongToPrefixes(t *testing.T) {
	for _, item := range []struct {
		raw   string
		valid bool
	}{
		{`{"kind":"prefix","spans":[],"columns":0,"text":""}`, true},
		{`{"kind":"prefix","spans":[],"columns":1}`, false},
		{`{"kind":"prefix","spans":[],"text":" "}`, false},
		{`{"kind":"prefix","spans":[],"columns":null,"text":""}`, false},
		{`{"kind":"open","spans":[]}`, true},
		{`{"kind":"open","spans":[],"columns":null}`, false},
		{`{"kind":"close","spans":[],"text":""}`, false},
	} {
		var marker SyntaxMarker
		if err := json.Unmarshal([]byte(item.raw), &marker); (err == nil) != item.valid {
			t.Errorf("%s: %v", item.raw, err)
		}
	}
}

func TestBinarySyntaxUsesPreorderIDs(t *testing.T) {
	// The second node has one prefix marker. The definition is detached.
	raw := []byte{
		0,
		1, 1, 2, 3, 1, 2, 1, 0, 2, 2, 2, '>', ' ',
		1, 5, 1, 4, 5,
	}
	facts, err := readSyntax(raw, 2)
	if err != nil {
		t.Fatal(err)
	}

	if facts.Nodes[0] != nil || facts.Nodes[1] == nil || len(facts.Nodes[1].Markers) != 1 {
		t.Fatalf("wrong source alignment: %+v", facts)
	}

	prefix := facts.Nodes[1].Markers[0].Prefix
	if prefix == nil || prefix.Columns != 2 || prefix.Text != "> " {
		t.Fatalf("invalid prefix: %+v", prefix)
	}

	if len(facts.Detached) != 1 || facts.Detached[0].Definition == nil {
		t.Fatal(facts.Detached)
	}

	for i := range len(raw) {
		if _, err := readSyntax(raw[:i], 2); err == nil {
			t.Fatalf("accepted truncation at %d", i)
		}
	}
}

func TestBinarySyntaxRejectsInvalidFields(t *testing.T) {
	for _, raw := range [][]byte{
		{2, 0},
		{0, 1, 6, 0},
		{0, 0x80, 0},
		{0, 0xff, 0xff, 0xff, 0xff, 0x10},
		{0, 1, 2, 0, 1, 1, 0xff},
		{0, 0, 0},
	} {
		if _, err := readSyntax(raw, 1); err == nil {
			t.Fatalf("accepted invalid syntax %x", raw)
		}
	}
}

func TestSyntaxMarkerSnapshots(t *testing.T) {
	for _, kind := range []string{"open", "close", "info", "separator", "definition", "prefix"} {
		ranges := []SyntaxSpan{{Start: 0, End: 1}}
		marker := plainMarker(kind, ranges)
		if kind == "prefix" {
			marker = SyntaxMarker{Prefix: &SyntaxMarkerPrefix{Spans: ranges, Columns: 4, Text: "\t"}}
		}

		snapshot := cloneMarkers([]SyntaxMarker{marker})[0]
		if snapshot.Kind() != kind {
			t.Fatal(snapshot)
		}

		snapshot.Spans()[0].End = 0
		if snapshot.Prefix != nil {
			snapshot.Prefix.Columns = 0
		}

		if marker.Spans()[0].End != 1 || (marker.Prefix != nil && marker.Prefix.Columns != 4) {
			t.Fatalf("mutated original %s", kind)
		}
	}
}
