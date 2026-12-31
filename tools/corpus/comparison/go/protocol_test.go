package worker

import (
	"encoding/json"
	"os"
	"testing"
)

func TestSharedProtocolCases(t *testing.T) {
	data, err := os.ReadFile("../../protocol/cases.json")

	if err != nil {
		t.Fatal(err)
	}

	var cases []struct {
		Schema string
		Valid  *bool
		JSON   *string
	}

	if err := json.Unmarshal(data, &cases); err != nil {
		t.Fatal(err)
	}

	schemas, err := loadSchemas()
	if err != nil {
		t.Fatal(err)
	}

	coverage := make(map[string]map[bool]bool)
	for name := range schemas {
		coverage[name] = make(map[bool]bool)
	}

	for index, item := range cases {
		outcomes, ok := coverage[item.Schema]
		if !ok || item.Valid == nil || item.JSON == nil {
			t.Fatalf("invalid fixture at case %d: schema %q", index+1, item.Schema)
		}

		outcomes[*item.Valid] = true
		data := []byte(*item.JSON)
		var err error

		switch item.Schema {
		case "source":
			err = decode(item.Schema, data, new(SourceRecord))
		case "difference":
			err = decode(item.Schema, data, new(DifferenceRow))
		case "plan":
			_, err = ParsePlan(data)
		case "results":
			err = decode(item.Schema, data, new(WorkerResults))
		default:
			t.Fatalf("missing decoder for %s", item.Schema)
		}

		if (err == nil) != *item.Valid {
			t.Errorf("case %d (%s): accepted=%v, want=%v (%v)", index+1, item.Schema, err == nil, *item.Valid, err)
		}
	}

	for name, outcomes := range coverage {
		if !outcomes[true] || !outcomes[false] {
			t.Errorf("%s needs both positive and negative fixtures", name)
		}
	}
}

func TestInvalidSchemaPatternIsRejectedDuringLoading(t *testing.T) {
	var definition schema
	raw := []byte(`{"kind":"object","properties":{"name":{"kind":"string","pattern":"["}}}`)
	if err := json.Unmarshal(raw, &definition); err == nil {
		t.Fatal("accepted invalid nested pattern")
	}
}
