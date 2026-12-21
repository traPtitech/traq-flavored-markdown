package markdown

import "testing"

func TestGrammarOwnsInputsAndEdits(t *testing.T) {
	recipe := GrammarRecipe{Plugins: []string{"base"}, Before: []RulePrecedence{{Rule: "rule"}}}
	order := []RuleID{1, 2}
	base := NewGrammar(recipe).WithPlugin("a").WithRuleOrder(order)
	left, right := base.WithoutPlugin("a"), base.WithPlugin("b")

	recipe.Plugins[0] = "changed"
	recipe.Before[0].Rule = "changed"
	order[0] = 3
	snapshot := left.Configuration()
	snapshot.Recipe.Plugins[0] = "changed"
	snapshot.Edits[0].AddPlugin.Plugin = "changed"
	snapshot.Edits[1].SetRuleOrder.Order[0] = 4

	for _, grammar := range []Grammar{base, left, right} {
		config := grammar.Configuration()
		if config.Recipe.Plugins[0] != "base" || config.Recipe.Before[0].Rule != "rule" || config.Edits[0].AddPlugin.Plugin != "a" || config.Edits[1].SetRuleOrder.Order[0] != 1 {
			t.Fatalf("grammar mutated: %+v", config)
		}
	}

	if len(base.Configuration().Edits) != 2 || left.Configuration().Edits[2].RemovePlugin == nil || right.Configuration().Edits[2].AddPlugin == nil {
		t.Fatalf("derived grammars share edits")
	}
}
