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

func TestGrammarConfigurationUsesUTF16Order(t *testing.T) {
	const first, last Plugin = "custom/\U00010000", "custom/\ue000"
	grammar, err := GrammarOf("example", last, first)
	if err != nil {
		t.Fatal(err)
	}

	plugins := grammar.Configuration().Plugins
	if plugins[0].Plugin != string(first) || plugins[1].Plugin != string(last) {
		t.Fatalf("unexpected configuration order: %v", plugins)
	}
}

func TestInvalidGrammarKeys(t *testing.T) {
	base, err := GrammarOf("example")
	if err != nil {
		t.Fatal(err)
	}

	var missing *Plugin

	for _, selection := range []Selection{
		nil, missing, Plugin(""), Plugin("core").Variant(""),
		Plugin("\xff"), Plugin("core").Variant("\xff"),
	} {
		if _, err := GrammarOf("example", selection); err == nil {
			t.Fatal("invalid selection accepted at construction")
		}

		if _, err := base.Derive(WithPlugin(selection)); err == nil {
			t.Fatal("invalid selection accepted during derivation")
		}
	}

	for _, order := range []string{"", "\xff"} {
		if _, err := GrammarOf(order); err == nil {
			t.Fatalf("accepted invalid order %q", order)
		}
	}

	for _, option := range []GrammarOption{
		nil, WithOrder(""), WithoutPlugin(""), WithOrder("\xff"), WithoutPlugin("\xff"),
	} {
		_, err := base.Derive(WithPlugin(Plugin("added")), option)
		var detail *Error
		if !errors.As(err, &detail) || detail.Code != ErrorCodeInvalidGrammar {
			t.Fatalf("expected invalid_grammar during derivation, got %v", err)
		}
	}

	checkConfiguration(t, base, `{"order":"example","plugins":[]}`)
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

	preserved, err := base.Derive(WithPlugin(spoiler))
	if err != nil {
		t.Fatal(err)
	}

	replaced, err := base.Derive(WithPlugin(spoiler.Variant("pipe")))
	if err != nil {
		t.Fatal(err)
	}

	removed, err := base.Derive(WithoutPlugin(spoiler), WithoutPlugin(spoiler))
	if err != nil {
		t.Fatal(err)
	}

	restored, err := removed.Derive(WithPlugin(spoiler))
	if err != nil {
		t.Fatal(err)
	}

	for _, grammar := range []Grammar{base, preserved, replaced, removed, restored} {
		if grammar.Order() != "example/v1" {
			t.Fatalf("lost order %q", grammar.Order())
		}
	}

	const original = `{"order":"example/v1","plugins":[{"plugin":"custom/spoiler","variant":"bang"}]}`
	changed, err := base.Derive(WithOrder("other"))
	if err != nil {
		t.Fatal(err)
	}

	checkConfiguration(t, changed, `{"order":"other","plugins":[{"plugin":"custom/spoiler","variant":"bang"}]}`)
	checkConfiguration(t, base, original)
	checkConfiguration(t, preserved, original)
	checkConfiguration(t, replaced, `{"order":"example/v1","plugins":[{"plugin":"custom/spoiler","variant":"pipe"}]}`)
	checkConfiguration(t, removed, `{"order":"example/v1","plugins":[]}`)
	checkConfiguration(t, restored, `{"order":"example/v1","plugins":[{"plugin":"custom/spoiler"}]}`)
}

func TestGrammarOptionsApplyInOrder(t *testing.T) {
	const spoiler Plugin = "custom/spoiler"
	base, err := GrammarOf("example")
	if err != nil {
		t.Fatal(err)
	}

	derived, err := base.Derive(
		WithPlugin(spoiler.Variant("bang")),
		WithOrder("other"),
		WithPlugin(spoiler.Variant("pipe")),
		WithPlugin(spoiler),
	)
	if err != nil {
		t.Fatal(err)
	}

	reset, err := derived.Derive(WithoutPlugin(spoiler), WithPlugin(spoiler))
	if err != nil {
		t.Fatal(err)
	}

	checkConfiguration(t, base, `{"order":"example","plugins":[]}`)
	checkConfiguration(t, derived, `{"order":"other","plugins":[{"plugin":"custom/spoiler","variant":"pipe"}]}`)
	checkConfiguration(t, reset, `{"order":"other","plugins":[{"plugin":"custom/spoiler"}]}`)
}
