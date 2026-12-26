package markdown

import (
	"encoding/json"
	"errors"
	"testing"
)

func checkConfiguration(t *testing.T, grammar Grammar, want string) {
	t.Helper()

	got, err := json.Marshal(grammar.Configuration())
	if err != nil {
		t.Fatal(err)
	}

	if string(got) != want {
		t.Fatalf("got %s, want %s", got, want)
	}
}

func TestGrammarOfNormalizesSelections(t *testing.T) {
	const core, spoiler Plugin = "base/core", "custom/spoiler"
	bang := spoiler.Variant("bang")

	for _, selections := range [][]Selection{
		{core, bang},
		{spoiler, core, bang, core},
		{bang, bang, core, spoiler},
	} {
		grammar, err := GrammarOf("example/v1", selections...)
		if err != nil {
			t.Fatal(err)
		}

		checkConfiguration(t, grammar, `{"order":"example/v1","plugins":[{"plugin":"base/core"},{"plugin":"custom/spoiler","variant":"bang"}]}`)
	}

	pipe := spoiler.Variant("pipe")
	for _, selections := range [][]Selection{{bang, spoiler, pipe}, {pipe, bang}} {
		_, err := GrammarOf("example/v1", selections...)
		var detail *Error
		if !errors.As(err, &detail) || detail.Code != ErrorCodeInvalidGrammar {
			t.Fatalf("expected a variant conflict, got %v", err)
		}
	}

	if _, err := GrammarOf("example/v1", nil); err == nil {
		t.Fatal("accepted a missing plugin selection")
	} else {
		var detail *Error
		if !errors.As(err, &detail) || detail.Code != ErrorCodeInvalidGrammar {
			t.Fatalf("expected invalid_grammar, got %v", err)
		}
	}
}

func TestGrammarDerivationsOwnTheirSelections(t *testing.T) {
	const spoiler Plugin = "custom/spoiler"
	selections := []Selection{spoiler.Variant("bang")}
	base, err := GrammarOf("example/v1", selections...)
	if err != nil {
		t.Fatal(err)
	}

	selections[0] = Plugin("changed")
	snapshot := base.Configuration()
	snapshot.Plugins[0].Plugin = "changed"
	*snapshot.Plugins[0].Variant.Value = "changed"

	preserved := base.With(spoiler)
	replaced := base.With(spoiler.Variant("pipe"))
	removed := base.Without(spoiler).Without(spoiler)
	restored := removed.With(spoiler)

	for _, grammar := range []Grammar{base, preserved, replaced, removed, restored} {
		if grammar.Order() != "example/v1" {
			t.Fatalf("lost order %q", grammar.Order())
		}
	}

	const original = `{"order":"example/v1","plugins":[{"plugin":"custom/spoiler","variant":"bang"}]}`
	checkConfiguration(t, base, original)
	checkConfiguration(t, preserved, original)
	checkConfiguration(t, replaced, `{"order":"example/v1","plugins":[{"plugin":"custom/spoiler","variant":"pipe"}]}`)
	checkConfiguration(t, removed, `{"order":"example/v1","plugins":[]}`)
	checkConfiguration(t, restored, `{"order":"example/v1","plugins":[{"plugin":"custom/spoiler"}]}`)
}
