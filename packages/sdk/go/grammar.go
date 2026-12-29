package markdown

import (
	"fmt"
	"maps"
	"reflect"
	"slices"
	"strings"
	"unicode/utf16"
	"unicode/utf8"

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

// JSON encoding replaces invalid bytes, which can silently change a grammar key.
func validGrammarKey(key string) bool {
	return key != "" && utf8.ValidString(key)
}

func validateOrder(order string) error {
	if !validGrammarKey(order) {
		return &Error{Code: ErrorCodeInvalidGrammar, Path: "$.order", Message: "expected a nonempty UTF-8 rule order"}
	}

	return nil
}

func readSelection(selection Selection) (Plugin, pluginVariant, error) {
	value := reflect.ValueOf(selection)
	if selection == nil || value.Kind() == reflect.Pointer && value.IsNil() {
		return "", pluginVariant{}, &Error{Code: ErrorCodeInvalidGrammar, Message: "missing plugin selection"}
	}

	plugin, name, explicit := selection.Syntax()
	if !validGrammarKey(string(plugin)) || explicit && !validGrammarKey(name) {
		return "", pluginVariant{}, &Error{Code: ErrorCodeInvalidGrammar, Message: "expected nonempty UTF-8 plugin and variant keys"}
	}

	return plugin, pluginVariant{name: name, explicit: explicit}, nil
}

// GrammarOf combines selections in any order. Explicit variants must agree.
func GrammarOf(order string, selections ...Selection) (Grammar, error) {
	if err := validateOrder(order); err != nil {
		return Grammar{}, err
	}

	plugins := make(map[Plugin]pluginVariant, len(selections))

	for _, selection := range selections {
		plugin, next, err := readSelection(selection)
		if err != nil {
			return Grammar{}, err
		}

		current := plugins[plugin]

		if current.explicit {
			if next.explicit && current.name != next.name {
				return Grammar{}, &Error{
					Code:    ErrorCodeInvalidGrammar,
					Message: fmt.Sprintf("conflicting variants for plugin %q", plugin),
				}
			}

			continue
		}

		plugins[plugin] = next
	}

	return Grammar{order: order, plugins: plugins}, nil
}

// Order identifies the active rule order.
func (g Grammar) Order() string { return g.order }

type grammarDraft Grammar

// GrammarOption describes a change applied by Grammar.Derive.
type GrammarOption func(*grammarDraft) error

// Derive applies options in order to a private copy of the grammar.
func (g Grammar) Derive(options ...GrammarOption) (Grammar, error) {
	if err := validateOrder(g.order); err != nil {
		return Grammar{}, err
	}

	if len(options) == 0 {
		return g, nil
	}

	draft := grammarDraft{order: g.order, plugins: maps.Clone(g.plugins)}

	for _, option := range options {
		if option == nil {
			return Grammar{}, &Error{Code: ErrorCodeInvalidGrammar, Message: "missing grammar option"}
		}

		if err := option(&draft); err != nil {
			return Grammar{}, err
		}
	}

	return Grammar(draft), nil
}

// WithOrder changes rule precedence while preserving the selected plugins.
func WithOrder(order string) GrammarOption {
	return func(draft *grammarDraft) error {
		if err := validateOrder(order); err != nil {
			return err
		}

		draft.order = order
		return nil
	}
}

// WithPlugin preserves the current variant unless the selection specifies one.
func WithPlugin(selection Selection) GrammarOption {
	return func(draft *grammarDraft) error {
		plugin, next, err := readSelection(selection)
		if err != nil {
			return err
		}

		if !next.explicit && draft.plugins[plugin].explicit {
			return nil
		}

		draft.plugins[plugin] = next
		return nil
	}
}

// WithoutPlugin removes both the plugin and its variant.
func WithoutPlugin(plugin Plugin) GrammarOption {
	return func(draft *grammarDraft) error {
		if !validGrammarKey(string(plugin)) {
			return &Error{Code: ErrorCodeInvalidGrammar, Message: "expected a nonempty UTF-8 plugin key"}
		}

		delete(draft.plugins, plugin)
		return nil
	}
}

// Configuration indices use the same UTF-16 ordering as the other SDKs.
func comparePluginNames(a, b Plugin) int {
	if utf8.RuneCountInString(string(a)) == len(a) && utf8.RuneCountInString(string(b)) == len(b) {
		return strings.Compare(string(a), string(b))
	}

	return slices.Compare(utf16.Encode([]rune(a)), utf16.Encode([]rune(b)))
}

// Configuration returns a detached snapshot ordered by plugin name.
func (g Grammar) Configuration() GrammarConfiguration {
	plugins := make([]PluginSelection, 0, len(g.plugins))

	for _, plugin := range slices.SortedFunc(maps.Keys(g.plugins), comparePluginNames) {
		selection := PluginSelection{Plugin: string(plugin)}
		if variant := g.plugins[plugin]; variant.explicit {
			selection.Variant = contract.NullableField[string]{Present: true, Value: new(variant.name)}
		}

		plugins = append(plugins, selection)
	}

	return GrammarConfiguration{Order: g.order, Plugins: plugins}
}
