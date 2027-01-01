package ast

import (
	"encoding/json"

	"github.com/traPtitech/traq-flavored-markdown/packages/core/go/contract"
)

// SourceTextLayout selects the payload field that may borrow its value from the original source.
type SourceTextLayout struct{ Kind, Field string }

type LayoutOptions struct {
	SourceText SourceTextLayout
	Limits     Limits
}

// Layout describes the ordered payload fields negotiated with one runtime.
type Layout struct {
	identity   *layoutIdentity
	sourceText SourceTextLayout
	limits     Limits
	kinds      []field
	ids        map[string]int
}

type field struct {
	name, kind    string
	literal       string
	discriminator string
	members       []field
	index         map[string]int
	variants      []string
}

func CompileLayout(raw []byte, options LayoutOptions) (*Layout, error) {
	var schema []any
	if json.Unmarshal(raw, &schema) != nil || schema == nil || len(schema) > contract.MaxLayoutKinds {
		return nil, malformed
	}

	kinds, ids, err := compileNamedFields(schema, 1)
	if err != nil {
		return nil, malformed
	}

	limits, err := layoutLimits(options.Limits)
	if err != nil {
		return nil, err
	}

	if text := options.SourceText; text != (SourceTextLayout{}) {
		index, ok := ids[text.Kind]
		if !ok || text.Field == "" || kinds[index].singleStringField() != text.Field {
			return nil, malformed
		}
	}

	return &Layout{
		identity:   new(layoutIdentity),
		sourceText: options.SourceText,
		limits:     limits,
		kinds:      kinds,
		ids:        ids,
	}, nil
}

func (f field) singleStringField() string {
	if f.kind == "object" && len(f.members) == 1 && f.members[0].kind == "string" {
		return f.members[0].name
	}

	return ""
}

func layoutLimits(limits Limits) (Limits, error) {
	if limits == (Limits{}) {
		return DefaultLimits(), nil
	}

	if limits.SourceBytes <= 0 || limits.PayloadBytes <= 0 || limits.Nodes <= 0 || limits.Depth <= 0 {
		return Limits{}, malformed
	}

	limits.SourceBytes = min(limits.SourceBytes, maxSourceBytes)
	limits.PayloadBytes = min(limits.PayloadBytes, maxPayloadBytes)
	limits.Nodes = min(limits.Nodes, maxDocumentNodes)
	limits.Depth = min(limits.Depth, maxDocumentDepth)

	return limits, nil
}

func (l *Layout) Limits() Limits { return l.limits }

func compileNamedFields(schema any, depth int) ([]field, map[string]int, error) {
	list, ok := schema.([]any)
	if !ok {
		return nil, nil, malformed
	}

	index := make(map[string]int, len(list))
	fields := make([]field, len(list))

	for i, pair := range list {
		p, ok := pair.([]any)
		if !ok || len(p) != 2 {
			return nil, nil, malformed
		}

		name, ok := p[0].(string)
		if _, exists := index[name]; !ok || name == "" || exists {
			return nil, nil, malformed
		}

		index[name] = i
		f, err := compileField(p[1], depth)
		if err != nil {
			return nil, nil, err
		}

		f.name = name
		fields[i] = f
	}

	return fields, index, nil
}

func compileField(schema any, depth int) (field, error) {
	if depth > contract.MaxLayoutDepth {
		return field{}, malformed
	}

	if s, ok := schema.(string); ok {
		switch s {
		case "uint", "string", "boolean", "float":
			return field{kind: s}, nil
		}
	}

	object, ok := schema.(map[string]any)
	if !ok || len(object) != 1 {
		return field{}, malformed
	}

	for kind, v := range object {
		f := field{kind: kind}

		switch kind {
		case "literal":
			literal, ok := v.(string)
			if !ok {
				return field{}, malformed
			}

			f.literal = literal
		case "object":
			fields, index, err := compileNamedFields(v, depth+1)
			if err != nil {
				return field{}, err
			}

			f.members = fields
			f.index = index
		case "array", "nullable":
			member, err := compileField(v, depth+1)
			if err != nil {
				return field{}, err
			}

			f.members = []field{member}
		case "choice":
			return compileChoice(v, depth)
		case "variants":
			list, ok := v.([]any)
			if !ok || len(list) == 0 {
				return field{}, malformed
			}

			f.index = make(map[string]int, len(list))
			f.variants = make([]string, len(list))

			for i, item := range list {
				tag, ok := item.(string)
				if _, duplicate := f.index[tag]; !ok || duplicate {
					return field{}, malformed
				}

				f.index[tag] = i
				f.variants[i] = tag
			}
		default:
			return field{}, malformed
		}

		return f, nil
	}

	return field{}, malformed
}

func compileChoice(schema any, depth int) (field, error) {
	items, ok := schema.([]any)
	if !ok || len(items) == 0 {
		return field{}, malformed
	}

	choice := field{kind: "choice", index: make(map[string]int, len(items))}

	for _, item := range items {
		branch, err := compileField(item, depth+1)
		if err != nil || branch.kind != "object" {
			return field{}, malformed
		}

		var tag string

		for _, member := range branch.members {
			if member.kind != "literal" {
				continue
			}

			if tag != "" || member.literal == "" {
				return field{}, malformed
			}

			if choice.discriminator != "" && choice.discriminator != member.name {
				return field{}, malformed
			}

			choice.discriminator = member.name
			tag = member.literal
		}

		if _, duplicate := choice.index[tag]; tag == "" || duplicate {
			return field{}, malformed
		}

		choice.index[tag] = len(choice.members)
		choice.members = append(choice.members, branch)
	}

	return choice, nil
}
