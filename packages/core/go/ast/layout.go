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
	ids        map[string]uint16
}

type field struct {
	name, kind    string
	literal       string
	discriminator string
	members       []field
	variants      []string
}

func CompileLayout(raw []byte, options LayoutOptions) (*Layout, error) {
	var schema []any
	if json.Unmarshal(raw, &schema) != nil || schema == nil || len(schema) > contract.MaxLayoutKinds {
		return nil, malformed
	}

	kinds, err := compileNamedFields(schema, 1)
	if err != nil {
		return nil, malformed
	}

	limits, err := layoutLimits(options.Limits)
	if err != nil {
		return nil, err
	}

	ids := make(map[string]uint16, len(kinds))
	for index, kind := range kinds {
		ids[kind.name] = uint16(index)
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

func compileNamedFields(schema any, depth int) ([]field, error) {
	list, ok := schema.([]any)
	if !ok {
		return nil, malformed
	}

	seen := make(map[string]bool, len(list))
	fields := make([]field, len(list))

	for i, pair := range list {
		p, ok := pair.([]any)
		if !ok || len(p) != 2 {
			return nil, malformed
		}

		name, ok := p[0].(string)
		if !ok || name == "" || seen[name] {
			return nil, malformed
		}

		seen[name] = true
		f, err := compileField(p[1], depth)
		if err != nil {
			return nil, err
		}

		f.name = name
		fields[i] = f
	}

	return fields, nil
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
			fields, err := compileNamedFields(v, depth+1)
			if err != nil {
				return field{}, err
			}

			f.members = fields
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

			seen := make(map[string]bool, len(list))

			for _, item := range list {
				tag, ok := item.(string)
				if !ok || seen[tag] {
					return field{}, malformed
				}

				seen[tag] = true
				f.variants = append(f.variants, tag)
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

	choice := field{kind: "choice"}
	seen := make(map[string]bool, len(items))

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

			if tag != "" || member.literal == "" || seen[member.literal] {
				return field{}, malformed
			}

			if choice.discriminator != "" && choice.discriminator != member.name {
				return field{}, malformed
			}

			choice.discriminator = member.name
			tag = member.literal
		}

		if tag == "" {
			return field{}, malformed
		}

		seen[tag] = true
		choice.variants = append(choice.variants, tag)
		choice.members = append(choice.members, branch)
	}

	return choice, nil
}
