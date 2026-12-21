package markdown

import "slices"

// Grammar owns a recipe and its ordered edits. The zero value is an empty grammar.
type Grammar struct {
	recipe GrammarRecipe
	edits  []GrammarEdit
}

func NewGrammar(recipe GrammarRecipe) Grammar {
	return Grammar{recipe: copyRecipe(recipe)}
}

func copyRecipe(recipe GrammarRecipe) GrammarRecipe {
	return GrammarRecipe{
		Plugins: append([]string{}, recipe.Plugins...),
		Before:  append([]RulePrecedence{}, recipe.Before...),
	}
}

func (g Grammar) with(edit GrammarEdit) Grammar {
	g.edits = append(slices.Clip(g.edits), edit)
	return g
}

func (g Grammar) WithPlugin(plugin string) Grammar {
	return g.with(GrammarEdit{AddPlugin: &GrammarEditAddPlugin{Plugin: plugin}})
}

func (g Grammar) WithoutPlugin(plugin string) Grammar {
	return g.with(GrammarEdit{RemovePlugin: &GrammarEditRemovePlugin{Plugin: plugin}})
}

func (g Grammar) WithRuleBefore(rule, anchor RuleID) Grammar {
	return g.with(GrammarEdit{MoveRuleBefore: &GrammarEditMoveRuleBefore{Rule: rule, Anchor: anchor}})
}

func (g Grammar) WithRuleOrder(order []RuleID) Grammar {
	return g.with(GrammarEdit{SetRuleOrder: &GrammarEditSetRuleOrder{Order: append([]RuleID{}, order...)}})
}

// Configuration returns an independent snapshot, including each edit's arguments.
func (g Grammar) Configuration() GrammarConfiguration {
	edits := make([]GrammarEdit, len(g.edits))
	for i, edit := range g.edits {
		switch {
		case edit.AddPlugin != nil:
			edits[i].AddPlugin = new(*edit.AddPlugin)
		case edit.RemovePlugin != nil:
			edits[i].RemovePlugin = new(*edit.RemovePlugin)
		case edit.MoveRuleBefore != nil:
			edits[i].MoveRuleBefore = new(*edit.MoveRuleBefore)
		case edit.SetRuleOrder != nil:
			edits[i].SetRuleOrder = &GrammarEditSetRuleOrder{Order: slices.Clone(edit.SetRuleOrder.Order)}
		}
	}
	return GrammarConfiguration{Recipe: copyRecipe(g.recipe), Edits: edits}
}
