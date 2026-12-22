package markdown

import (
	"fmt"
	"maps"
	"slices"

	"github.com/traPtitech/traq-flavored-markdown/packages/core/go/contract"
	"github.com/traPtitech/traq-flavored-markdown/packages/core/go/syntax"
)

type Plugin = syntax.Plugin
type Selection = syntax.Selection

// Grammar is an immutable selection of plugins under a profile's rule order.
type Grammar struct {
	order   string
	plugins map[Plugin]pluginVariant
}

type pluginVariant struct {
	name     string
	explicit bool
}

// GrammarOf combines selections in any order. Explicit variants must agree.
func GrammarOf(order string, selections ...Selection) (Grammar, error) {
	plugins := make(map[Plugin]pluginVariant, len(selections))

	for _, selection := range selections {
		if selection == nil {
			return Grammar{}, &Error{Code: ErrorCodeInvalidRequest, Message: "missing plugin selection"}
		}

		plugin, name, explicit := selection.Syntax()
		current := plugins[plugin]

		if current.explicit {
			if explicit && current.name != name {
				return Grammar{}, &Error{
					Code:    ErrorCodeInvalidRequest,
					Message: fmt.Sprintf("conflicting variants for plugin %q", plugin),
				}
			}

			continue
		}

		plugins[plugin] = pluginVariant{name: name, explicit: explicit}
	}

	return Grammar{order: order, plugins: plugins}, nil
}

// Order identifies the rule priority policy used for every derived grammar.
func (g Grammar) Order() string { return g.order }

// With preserves the current variant unless the selection specifies one.
func (g Grammar) With(selection Selection) Grammar {
	plugin, name, explicit := selection.Syntax()
	next := pluginVariant{name: name, explicit: explicit}
	if current, ok := g.plugins[plugin]; ok && (!explicit || current == next) {
		return g
	}

	if g.plugins == nil {
		g.plugins = make(map[Plugin]pluginVariant)
	} else {
		g.plugins = maps.Clone(g.plugins)
	}

	g.plugins[plugin] = next
	return g
}

// Without removes both the plugin and its variant.
func (g Grammar) Without(plugin Plugin) Grammar {
	if _, ok := g.plugins[plugin]; !ok {
		return g
	}

	g.plugins = maps.Clone(g.plugins)
	delete(g.plugins, plugin)
	return g
}

// Configuration returns a detached snapshot ordered by plugin name.
func (g Grammar) Configuration() GrammarConfiguration {
	plugins := make([]PluginSelection, 0, len(g.plugins))

	for _, plugin := range slices.Sorted(maps.Keys(g.plugins)) {
		selection := PluginSelection{Plugin: string(plugin)}
		if variant := g.plugins[plugin]; variant.explicit {
			selection.Variant = contract.NullableField[string]{Present: true, Value: new(variant.name)}
		}

		plugins = append(plugins, selection)
	}

	return GrammarConfiguration{Order: g.order, Plugins: plugins}
}
