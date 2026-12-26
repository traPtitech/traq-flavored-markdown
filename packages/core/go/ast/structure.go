package ast

import "slices"

// NodeStructure is generated from a native payload's structural contract.
type NodeStructure struct {
	Role     string
	Children ChildStructure
	// Parents restricts the immediate parent by kind. A nil slice permits roots and any parent.
	Parents []string
}

type ChildStructure struct {
	Kind     string
	Roles    []string
	Types    []string
	Nonempty bool
	Prefix   []string
	Rest     string
	HasArity bool
}

// StructuredPayload supplies a node's role and structural constraints for document validation.
type StructuredPayload interface {
	Payload
	NodeStructure() NodeStructure
}

type nodeShape struct {
	kind     string
	role     string
	children int
}

type boundPayload struct {
	data      Payload
	structure NodeStructure
}

func bindPayload(payload Payload) boundPayload {
	structure := NodeStructure{Role: "opaque", Children: ChildStructure{Kind: "any"}}
	if metadata, ok := payload.(StructuredPayload); ok {
		structure = metadata.NodeStructure()
	}

	return boundPayload{data: payload, structure: structure}
}

func (payload boundPayload) validateChildren(span Span, children []nodeShape, path string) error {
	policy := payload.structure.Children

	invalidChildren := func() error {
		return &ValidationError{Path: path + ".children", Span: &span, Message: "children do not match the node structural contract"}
	}

	if policy.Nonempty && len(children) == 0 {
		return invalidChildren()
	}

	switch policy.Kind {
	case "any":
		return nil

	case "leaf":
		if len(children) != 0 {
			return invalidChildren()
		}

	case "roles":
		for _, child := range children {
			if !slices.Contains(policy.Roles, child.role) {
				return invalidChildren()
			}
		}

	case "types":
		for _, child := range children {
			if !slices.Contains(policy.Types, child.kind) {
				return invalidChildren()
			}
		}

	case "sequence":
		if len(children) < len(policy.Prefix) {
			return invalidChildren()
		}

		arity := -1

		if policy.HasArity {
			counter, ok := payload.data.(interface{ ChildArity() int })
			if !ok {
				return invalidChildren()
			}

			arity = counter.ChildArity()
			if arity <= 0 {
				return invalidChildren()
			}
		}

		for index, child := range children {
			expected := policy.Rest

			if index < len(policy.Prefix) {
				expected = policy.Prefix[index]
			}

			if child.kind != expected || (policy.HasArity && child.children != arity) {
				return invalidChildren()
			}
		}

	default:
		return invalid(path+".data", "unknown node structural policy")
	}

	return nil
}
