package example

import (
	"encoding/json"
	"os"
	"reflect"
	"testing"
)

func TestSharedWireCases(t *testing.T) {
	raw, err := os.ReadFile("cases.json")
	if err != nil {
		t.Fatal(err)
	}

	var cases []struct {
		Name     string
		Input    json.RawMessage
		Expected map[string]any
	}

	if err := json.Unmarshal(raw, &cases); err != nil {
		t.Fatal(err)
	}

	for _, tc := range cases {
		t.Run(tc.Name, func(t *testing.T) {
			var settings Settings
			err := json.Unmarshal(tc.Input, &settings)
			if tc.Expected == nil {
				if err == nil {
					t.Fatalf("accepted %s", tc.Input)
				}

				return
			}

			if err != nil {
				t.Fatal(err)
			}

			wire, err := json.Marshal(settings)
			if err != nil {
				t.Fatal(err)
			}

			var decoded Settings
			if err := json.Unmarshal(wire, &decoded); err != nil {
				t.Fatal(err)
			}

			if !reflect.DeepEqual(settings, decoded) {
				t.Fatalf("round trip changed %#v to %#v", settings, decoded)
			}

			var got map[string]any
			if err := json.Unmarshal(wire, &got); err != nil {
				t.Fatal(err)
			}

			if !reflect.DeepEqual(got, tc.Expected) {
				t.Fatalf("encoded %s, want %v", wire, tc.Expected)
			}
		})
	}
}
