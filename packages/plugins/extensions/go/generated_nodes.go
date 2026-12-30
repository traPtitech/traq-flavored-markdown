// Code generated from Rust contracts. DO NOT EDIT.

package extensions

import (
	"encoding/json"
	"fmt"
	"github.com/traPtitech/traq-flavored-markdown/packages/core/go/ast"
	"github.com/traPtitech/traq-flavored-markdown/packages/core/go/contract"
)

// BlockMath represents the BlockMath contract.
type BlockMath struct {
	Tex string `json:"tex"`
}

func (value *BlockMath) UnmarshalJSON(raw []byte) error {
	return value.DecodeContract(contract.JSON(raw))
}

func (value *BlockMath) DecodeContract(raw contract.Value) error {
	object, err := contract.Object(raw)
	if err != nil {
		return err
	}

	var decoded BlockMath

	if err := contract.Fields(object, "tex"); err != nil {
		return err
	}

	if raw, present := object.Lookup("tex"); present {
		if err := (contract.Decode[string])(raw, &decoded.Tex); err != nil {
			return fmt.Errorf("field %q: %w", "tex", err)
		}
	} else {
		return fmt.Errorf("missing required field %q", "tex")
	}

	*value = decoded
	return nil
}

// Cell represents the Cell contract.
type Cell struct {
}

func (value *Cell) UnmarshalJSON(raw []byte) error {
	return value.DecodeContract(contract.JSON(raw))
}

func (value *Cell) DecodeContract(raw contract.Value) error {
	object, err := contract.Object(raw)
	if err != nil {
		return err
	}

	var decoded Cell

	if err := contract.Fields(object); err != nil {
		return err
	}

	*value = decoded
	return nil
}

// HeaderRow represents the HeaderRow contract.
type HeaderRow struct {
}

func (value *HeaderRow) UnmarshalJSON(raw []byte) error {
	return value.DecodeContract(contract.JSON(raw))
}

func (value *HeaderRow) DecodeContract(raw contract.Value) error {
	object, err := contract.Object(raw)
	if err != nil {
		return err
	}

	var decoded HeaderRow

	if err := contract.Fields(object); err != nil {
		return err
	}

	*value = decoded
	return nil
}

// InlineMath represents the InlineMath contract.
type InlineMath struct {
	Tex string `json:"tex"`
}

func (value *InlineMath) UnmarshalJSON(raw []byte) error {
	return value.DecodeContract(contract.JSON(raw))
}

func (value *InlineMath) DecodeContract(raw contract.Value) error {
	object, err := contract.Object(raw)
	if err != nil {
		return err
	}

	var decoded InlineMath

	if err := contract.Fields(object, "tex"); err != nil {
		return err
	}

	if raw, present := object.Lookup("tex"); present {
		if err := (contract.Decode[string])(raw, &decoded.Tex); err != nil {
			return fmt.Errorf("field %q: %w", "tex", err)
		}
	} else {
		return fmt.Errorf("missing required field %q", "tex")
	}

	*value = decoded
	return nil
}

// Mark represents the Mark contract.
type Mark struct {
}

func (value *Mark) UnmarshalJSON(raw []byte) error {
	return value.DecodeContract(contract.JSON(raw))
}

func (value *Mark) DecodeContract(raw contract.Value) error {
	object, err := contract.Object(raw)
	if err != nil {
		return err
	}

	var decoded Mark

	if err := contract.Fields(object); err != nil {
		return err
	}

	*value = decoded
	return nil
}

// Row represents the Row contract.
type Row struct {
}

func (value *Row) UnmarshalJSON(raw []byte) error {
	return value.DecodeContract(contract.JSON(raw))
}

func (value *Row) DecodeContract(raw contract.Value) error {
	object, err := contract.Object(raw)
	if err != nil {
		return err
	}

	var decoded Row

	if err := contract.Fields(object); err != nil {
		return err
	}

	*value = decoded
	return nil
}

// Strikethrough represents the Strikethrough contract.
type Strikethrough struct {
}

func (value *Strikethrough) UnmarshalJSON(raw []byte) error {
	return value.DecodeContract(contract.JSON(raw))
}

func (value *Strikethrough) DecodeContract(raw contract.Value) error {
	object, err := contract.Object(raw)
	if err != nil {
		return err
	}

	var decoded Strikethrough

	if err := contract.Fields(object); err != nil {
		return err
	}

	*value = decoded
	return nil
}

// Table represents the Table contract.
type Table struct {
	Alignments []*Alignment `json:"alignments"`
}

func (value *Table) UnmarshalJSON(raw []byte) error {
	return value.DecodeContract(contract.JSON(raw))
}

func (value *Table) DecodeContract(raw contract.Value) error {
	object, err := contract.Object(raw)
	if err != nil {
		return err
	}

	var decoded Table

	if err := contract.Fields(object, "alignments"); err != nil {
		return err
	}

	if raw, present := object.Lookup("alignments"); present {
		if err := (func(raw contract.Value, value *[]*Alignment) error {
			if err := contract.Array(raw, value, func(raw contract.Value, value **Alignment) error {
				return contract.Nullable(raw, value, contract.Decode[Alignment])
			}); err != nil {
				return err
			}

			if len(*value) < 1 {
				return fmt.Errorf("array shorter than schema bound")
			}

			return nil
		})(raw, &decoded.Alignments); err != nil {
			return fmt.Errorf("field %q: %w", "alignments", err)
		}
	} else {
		return fmt.Errorf("missing required field %q", "alignments")
	}

	*value = decoded
	return nil
}

// Alignment represents the Alignment contract.
type Alignment string

const (
	AlignmentLeft   Alignment = "left"
	AlignmentCenter Alignment = "center"
	AlignmentRight  Alignment = "right"
)

func (value *Alignment) UnmarshalJSON(raw []byte) error {
	return value.DecodeContract(contract.JSON(raw))
}

func (value *Alignment) DecodeContract(raw contract.Value) error {
	var decoded string
	if err := contract.Decode(raw, &decoded); err != nil {
		return err
	}

	if err := contract.Enum(decoded, "left", "center", "right"); err != nil {
		return err
	}

	*value = Alignment(decoded)
	return nil
}

func (value Alignment) MarshalJSON() ([]byte, error) {
	if err := contract.Enum(string(value), "left", "center", "right"); err != nil {
		return nil, err
	}

	return json.Marshal(string(value))
}

const BlockMathName = "extensions.block_math"

func (*BlockMath) NodePayload() {}

func (*BlockMath) NodeKind() string { return BlockMathName }

func (p *BlockMath) DecodeScalar(key, value string) bool {
	if key != "tex" {
		return false
	}

	p.Tex = value

	return true
}

func (*BlockMath) NodeStructure() ast.NodeStructure {
	return ast.NodeStructure{Role: "block", Children: ast.ChildStructure{Kind: "leaf"}}
}

const CellName = "extensions.cell"

func (*Cell) NodePayload() {}

func (*Cell) NodeKind() string { return CellName }

func (*Cell) DecodeScalar(key, value string) bool { return key == "" && value == "" }

func (*Cell) NodeStructure() ast.NodeStructure {
	return ast.NodeStructure{Role: "structural", Parents: []string{"extensions.header_row", "extensions.row"}, Children: ast.ChildStructure{Kind: "roles", Roles: []string{"inline"}, Nonempty: false}}
}

const HeaderRowName = "extensions.header_row"

func (*HeaderRow) NodePayload() {}

func (*HeaderRow) NodeKind() string { return HeaderRowName }

func (*HeaderRow) DecodeScalar(key, value string) bool { return key == "" && value == "" }

func (*HeaderRow) NodeStructure() ast.NodeStructure {
	return ast.NodeStructure{Role: "structural", Parents: []string{"extensions.table"}, Children: ast.ChildStructure{Kind: "types", Types: []string{"extensions.cell"}, Nonempty: true}}
}

const InlineMathName = "extensions.inline_math"

func (*InlineMath) NodePayload() {}

func (*InlineMath) NodeKind() string { return InlineMathName }

func (p *InlineMath) DecodeScalar(key, value string) bool {
	if key != "tex" {
		return false
	}

	p.Tex = value

	return true
}

func (*InlineMath) NodeStructure() ast.NodeStructure {
	return ast.NodeStructure{Role: "inline", Children: ast.ChildStructure{Kind: "leaf"}}
}

const MarkName = "extensions.mark"

func (*Mark) NodePayload() {}

func (*Mark) NodeKind() string { return MarkName }

func (*Mark) DecodeScalar(key, value string) bool { return key == "" && value == "" }

func (*Mark) NodeStructure() ast.NodeStructure {
	return ast.NodeStructure{Role: "inline", Children: ast.ChildStructure{Kind: "roles", Roles: []string{"inline"}, Nonempty: false}}
}

const RowName = "extensions.row"

func (*Row) NodePayload() {}

func (*Row) NodeKind() string { return RowName }

func (*Row) DecodeScalar(key, value string) bool { return key == "" && value == "" }

func (*Row) NodeStructure() ast.NodeStructure {
	return ast.NodeStructure{Role: "structural", Parents: []string{"extensions.table"}, Children: ast.ChildStructure{Kind: "types", Types: []string{"extensions.cell"}, Nonempty: true}}
}

const StrikethroughName = "extensions.strikethrough"

func (*Strikethrough) NodePayload() {}

func (*Strikethrough) NodeKind() string { return StrikethroughName }

func (*Strikethrough) DecodeScalar(key, value string) bool { return key == "" && value == "" }

func (*Strikethrough) NodeStructure() ast.NodeStructure {
	return ast.NodeStructure{Role: "inline", Children: ast.ChildStructure{Kind: "roles", Roles: []string{"inline"}, Nonempty: false}}
}

const TableName = "extensions.table"

func (*Table) NodePayload() {}

func (*Table) NodeKind() string { return TableName }

func (*Table) NodeStructure() ast.NodeStructure {
	return ast.NodeStructure{Role: "block", Children: ast.ChildStructure{Kind: "sequence", Prefix: []string{"extensions.header_row"}, Rest: "extensions.row", HasArity: true}}
}

func (value *Table) ChildArity() int { return len(value.Alignments) }

func NewPayload(kind string) ast.Payload {
	switch kind {
	case BlockMathName:
		return &BlockMath{}
	case CellName:
		return &Cell{}
	case HeaderRowName:
		return &HeaderRow{}
	case InlineMathName:
		return &InlineMath{}
	case MarkName:
		return &Mark{}
	case RowName:
		return &Row{}
	case StrikethroughName:
		return &Strikethrough{}
	case TableName:
		return &Table{}
	}

	return nil
}
