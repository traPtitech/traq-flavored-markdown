package markdown

import (
	"slices"
	"testing"
)

func TestDeepSharedOutput(t *testing.T) {
	calls := 0
	chain := AST().Map(func(Document) (int, error) {
		calls++
		return calls, nil
	})

	for range 10000 {
		chain = chain.Map(func(n int) (int, error) { return n + 1, nil })
	}

	output := Combine(chain, chain, func(a, b int) ([2]int, error) { return [2]int{a, b}, nil })
	g := replyGrammar(t, emptyFrame())
	parser := parserFor(t, g, output)
	processor, err := g.session.Load().owner.Prepare(t.Context(), output)
	if err != nil {
		t.Fatal(err)
	}

	document, err := parserFor(t, g, AST()).Parse(t.Context(), "source")
	if err != nil {
		t.Fatal(err)
	}

	if result, err := parser.Parse(t.Context(), "text"); err != nil || result != [2]int{10001, 10001} {
		t.Fatalf("parse: %v, %v", result, err)
	}

	if result, err := processor.Process(t.Context(), document); err != nil || result != [2]int{10002, 10002} {
		t.Fatalf("process: %v, %v", result, err)
	}

	if size := parser.plan.Load().size; size != 1 {
		t.Fatalf("linear chain needs one live slot, got %d", size)
	}
}

func TestSharedOutputOrderAndLastUse(t *testing.T) {
	var events []string
	shared := AST().Map(func(doc Document) (string, error) {
		events = append(events, "shared")
		return doc.Source(), nil
	})

	first := shared.Map(func(value string) (int, error) {
		events = append(events, "first")
		return len(value), nil
	})

	second := shared.Map(func(value string) (string, error) {
		events = append(events, "second")
		return value + "!", nil
	})

	left := Combine(first, second, func(n int, s string) (string, error) { return s[:n] + s, nil })
	output := Combine(left, shared, func(a, b string) (string, error) { return a + b, nil })
	parser := parserFor(t, replyGrammar(t, emptyFrame()), output)
	got, err := parser.Parse(t.Context(), "abc")
	if err != nil || got != "abcabc!abc" || !slices.Equal(events, []string{"shared", "first", "second"}) {
		t.Fatalf("got %q, %v, events %v", got, err, events)
	}
}

func TestNativeSlotsSurviveEarlierHostSteps(t *testing.T) {
	left := Combine(textProjection(), AST(), func(text string, doc Document) (string, error) { return text + doc.Source(), nil })
	output := Combine(left, textProjection(), func(a, b string) (string, error) { return a + b, nil })
	parser := parserFor(t, replyGrammar(t, replyFrame(emptyFrame(), nil, `["first","second"]`)), output)
	if got, err := parser.Parse(t.Context(), "!"); err != nil || got != "first!second" {
		t.Fatalf("got %q, %v", got, err)
	}
}
