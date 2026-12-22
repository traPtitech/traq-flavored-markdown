// Package syntax describes grammar selections independently of a parser runtime.
package syntax

// Plugin is the stable name exported by a syntax plugin.
type Plugin string

// Selection identifies a plugin with an optional explicit variant.
type Selection interface {
	Syntax() (plugin Plugin, variant string, explicit bool)
}

func (p Plugin) Syntax() (Plugin, string, bool) {
	return p, "", false
}

// Variant selects a named implementation of this plugin.
func (p Plugin) Variant(name string) Selection {
	return variant{plugin: p, name: name}
}

type variant struct {
	plugin Plugin
	name   string
}

func (v variant) Syntax() (Plugin, string, bool) {
	return v.plugin, v.name, true
}
