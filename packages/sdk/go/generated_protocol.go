// Code generated from Rust contracts. DO NOT EDIT.

package markdown

import (
	"encoding/json"
	"fmt"
	"github.com/traPtitech/traq-flavored-markdown/packages/core/go/contract"
)

// GrammarCatalog Available order and variant names travel across hosts. IDs are catalog-local.
type GrammarCatalog struct {
	Groups        []GroupSpec    `json:"groups"`
	Orders        []string       `json:"orders"`
	PluginExports []PluginExport `json:"pluginExports"`
	Plugins       []PluginSpec   `json:"plugins"`
	Rules         []RuleSpec     `json:"rules"`
}

func (value *GrammarCatalog) UnmarshalJSON(raw []byte) error {
	return value.DecodeContract(contract.JSON(raw))
}

func (value *GrammarCatalog) DecodeContract(raw contract.Value) error {
	object, err := contract.Object(raw)
	if err != nil {
		return err
	}

	var decoded GrammarCatalog

	if err := contract.Fields(object, "groups", "orders", "pluginExports", "plugins", "rules"); err != nil {
		return err
	}

	if raw, present := object.Lookup("groups"); present {
		if err := (func(raw contract.Value, value *[]GroupSpec) error {
			if err := contract.Array(raw, value, contract.Decode[GroupSpec]); err != nil {
				return err
			}

			return nil
		})(raw, &decoded.Groups); err != nil {
			return fmt.Errorf("field %q: %w", "groups", err)
		}
	} else {
		return fmt.Errorf("missing required field %q", "groups")
	}

	if raw, present := object.Lookup("orders"); present {
		if err := (func(raw contract.Value, value *[]string) error {
			if err := contract.Array(raw, value, contract.Decode[string]); err != nil {
				return err
			}

			return nil
		})(raw, &decoded.Orders); err != nil {
			return fmt.Errorf("field %q: %w", "orders", err)
		}
	} else {
		return fmt.Errorf("missing required field %q", "orders")
	}

	if raw, present := object.Lookup("pluginExports"); present {
		if err := (func(raw contract.Value, value *[]PluginExport) error {
			if err := contract.Array(raw, value, contract.Decode[PluginExport]); err != nil {
				return err
			}

			return nil
		})(raw, &decoded.PluginExports); err != nil {
			return fmt.Errorf("field %q: %w", "pluginExports", err)
		}
	} else {
		return fmt.Errorf("missing required field %q", "pluginExports")
	}

	if raw, present := object.Lookup("plugins"); present {
		if err := (func(raw contract.Value, value *[]PluginSpec) error {
			if err := contract.Array(raw, value, contract.Decode[PluginSpec]); err != nil {
				return err
			}

			return nil
		})(raw, &decoded.Plugins); err != nil {
			return fmt.Errorf("field %q: %w", "plugins", err)
		}
	} else {
		return fmt.Errorf("missing required field %q", "plugins")
	}

	if raw, present := object.Lookup("rules"); present {
		if err := (func(raw contract.Value, value *[]RuleSpec) error {
			if err := contract.Array(raw, value, contract.Decode[RuleSpec]); err != nil {
				return err
			}

			return nil
		})(raw, &decoded.Rules); err != nil {
			return fmt.Errorf("field %q: %w", "rules", err)
		}
	} else {
		return fmt.Errorf("missing required field %q", "rules")
	}

	*value = decoded
	return nil
}

// CatalogGroupIndex represents the CatalogGroupIndex contract.
type CatalogGroupIndex uint32

func (value *CatalogGroupIndex) UnmarshalJSON(raw []byte) error {
	return value.DecodeContract(contract.JSON(raw))
}

func (value *CatalogGroupIndex) DecodeContract(raw contract.Value) error {
	var decoded uint32
	if err := (func(raw contract.Value, value *uint32) error {
		if err := contract.Decode(raw, value); err != nil {
			return err
		}

		if *value < 0 || *value > 4294967295 {
			return fmt.Errorf("number outside schema range")
		}

		return nil
	})(raw, &decoded); err != nil {
		return err
	}

	*value = CatalogGroupIndex(decoded)
	return nil
}

func (value CatalogGroupIndex) MarshalJSON() ([]byte, error) {
	raw, err := json.Marshal(uint32(value))
	if err != nil {
		return nil, err
	}

	var checked CatalogGroupIndex
	if err := json.Unmarshal(raw, &checked); err != nil {
		return nil, err
	}

	return raw, nil
}

// CatalogPluginIndex represents the CatalogPluginIndex contract.
type CatalogPluginIndex uint32

func (value *CatalogPluginIndex) UnmarshalJSON(raw []byte) error {
	return value.DecodeContract(contract.JSON(raw))
}

func (value *CatalogPluginIndex) DecodeContract(raw contract.Value) error {
	var decoded uint32
	if err := (func(raw contract.Value, value *uint32) error {
		if err := contract.Decode(raw, value); err != nil {
			return err
		}

		if *value < 0 || *value > 4294967295 {
			return fmt.Errorf("number outside schema range")
		}

		return nil
	})(raw, &decoded); err != nil {
		return err
	}

	*value = CatalogPluginIndex(decoded)
	return nil
}

func (value CatalogPluginIndex) MarshalJSON() ([]byte, error) {
	raw, err := json.Marshal(uint32(value))
	if err != nil {
		return nil, err
	}

	var checked CatalogPluginIndex
	if err := json.Unmarshal(raw, &checked); err != nil {
		return nil, err
	}

	return raw, nil
}

// CatalogRuleIndex represents the CatalogRuleIndex contract.
type CatalogRuleIndex uint32

func (value *CatalogRuleIndex) UnmarshalJSON(raw []byte) error {
	return value.DecodeContract(contract.JSON(raw))
}

func (value *CatalogRuleIndex) DecodeContract(raw contract.Value) error {
	var decoded uint32
	if err := (func(raw contract.Value, value *uint32) error {
		if err := contract.Decode(raw, value); err != nil {
			return err
		}

		if *value < 0 || *value > 4294967295 {
			return fmt.Errorf("number outside schema range")
		}

		return nil
	})(raw, &decoded); err != nil {
		return err
	}

	*value = CatalogRuleIndex(decoded)
	return nil
}

func (value CatalogRuleIndex) MarshalJSON() ([]byte, error) {
	raw, err := json.Marshal(uint32(value))
	if err != nil {
		return nil, err
	}

	var checked CatalogRuleIndex
	if err := json.Unmarshal(raw, &checked); err != nil {
		return nil, err
	}

	return raw, nil
}

// GroupSpec represents the GroupSpec contract.
type GroupSpec struct {
	Name   string                                    `json:"name"`
	Parent contract.NullableField[CatalogGroupIndex] `json:"parent,omitzero"`
}

func (value *GroupSpec) UnmarshalJSON(raw []byte) error {
	return value.DecodeContract(contract.JSON(raw))
}

func (value *GroupSpec) DecodeContract(raw contract.Value) error {
	object, err := contract.Object(raw)
	if err != nil {
		return err
	}

	var decoded GroupSpec

	if err := contract.Fields(object, "name", "parent"); err != nil {
		return err
	}

	if raw, present := object.Lookup("name"); present {
		if err := (contract.Decode[string])(raw, &decoded.Name); err != nil {
			return fmt.Errorf("field %q: %w", "name", err)
		}
	} else {
		return fmt.Errorf("missing required field %q", "name")
	}

	if raw, present := object.Lookup("parent"); present {
		if err := (func(raw contract.Value, value **CatalogGroupIndex) error {
			return contract.Nullable(raw, value, contract.Decode[CatalogGroupIndex])
		})(raw, &decoded.Parent.Value); err != nil {
			return fmt.Errorf("field %q: %w", "parent", err)
		}

		decoded.Parent.Present = true
	}

	*value = decoded
	return nil
}

// PluginExport represents the PluginExport contract.
type PluginExport struct {
	Group    string             `json:"group"`
	ID       CatalogPluginIndex `json:"id"`
	Member   string             `json:"member"`
	Variants []string           `json:"variants"`
}

func (value *PluginExport) UnmarshalJSON(raw []byte) error {
	return value.DecodeContract(contract.JSON(raw))
}

func (value *PluginExport) DecodeContract(raw contract.Value) error {
	object, err := contract.Object(raw)
	if err != nil {
		return err
	}

	var decoded PluginExport

	if err := contract.Fields(object, "group", "id", "member", "variants"); err != nil {
		return err
	}

	if raw, present := object.Lookup("group"); present {
		if err := (contract.Decode[string])(raw, &decoded.Group); err != nil {
			return fmt.Errorf("field %q: %w", "group", err)
		}
	} else {
		return fmt.Errorf("missing required field %q", "group")
	}

	if raw, present := object.Lookup("id"); present {
		if err := (contract.Decode[CatalogPluginIndex])(raw, &decoded.ID); err != nil {
			return fmt.Errorf("field %q: %w", "id", err)
		}
	} else {
		return fmt.Errorf("missing required field %q", "id")
	}

	if raw, present := object.Lookup("member"); present {
		if err := (contract.Decode[string])(raw, &decoded.Member); err != nil {
			return fmt.Errorf("field %q: %w", "member", err)
		}
	} else {
		return fmt.Errorf("missing required field %q", "member")
	}

	if raw, present := object.Lookup("variants"); present {
		if err := (func(raw contract.Value, value *[]string) error {
			if err := contract.Array(raw, value, contract.Decode[string]); err != nil {
				return err
			}

			return nil
		})(raw, &decoded.Variants); err != nil {
			return fmt.Errorf("field %q: %w", "variants", err)
		}
	} else {
		return fmt.Errorf("missing required field %q", "variants")
	}

	*value = decoded
	return nil
}

// PluginSpec represents the PluginSpec contract.
type PluginSpec struct {
	BlockPolicy  contract.NullableField[CatalogPluginIndex] `json:"blockPolicy,omitzero"`
	Group        contract.NullableField[CatalogGroupIndex]  `json:"group,omitzero"`
	Name         string                                     `json:"name"`
	Rules        []CatalogRuleIndex                         `json:"rules"`
	TextProvider contract.NullableField[CatalogPluginIndex] `json:"textProvider,omitzero"`
}

func (value *PluginSpec) UnmarshalJSON(raw []byte) error {
	return value.DecodeContract(contract.JSON(raw))
}

func (value *PluginSpec) DecodeContract(raw contract.Value) error {
	object, err := contract.Object(raw)
	if err != nil {
		return err
	}

	var decoded PluginSpec

	if err := contract.Fields(object, "blockPolicy", "group", "name", "rules", "textProvider"); err != nil {
		return err
	}

	if raw, present := object.Lookup("blockPolicy"); present {
		if err := (func(raw contract.Value, value **CatalogPluginIndex) error {
			return contract.Nullable(raw, value, contract.Decode[CatalogPluginIndex])
		})(raw, &decoded.BlockPolicy.Value); err != nil {
			return fmt.Errorf("field %q: %w", "blockPolicy", err)
		}

		decoded.BlockPolicy.Present = true
	}

	if raw, present := object.Lookup("group"); present {
		if err := (func(raw contract.Value, value **CatalogGroupIndex) error {
			return contract.Nullable(raw, value, contract.Decode[CatalogGroupIndex])
		})(raw, &decoded.Group.Value); err != nil {
			return fmt.Errorf("field %q: %w", "group", err)
		}

		decoded.Group.Present = true
	}

	if raw, present := object.Lookup("name"); present {
		if err := (contract.Decode[string])(raw, &decoded.Name); err != nil {
			return fmt.Errorf("field %q: %w", "name", err)
		}
	} else {
		return fmt.Errorf("missing required field %q", "name")
	}

	if raw, present := object.Lookup("rules"); present {
		if err := (func(raw contract.Value, value *[]CatalogRuleIndex) error {
			if err := contract.Array(raw, value, contract.Decode[CatalogRuleIndex]); err != nil {
				return err
			}

			return nil
		})(raw, &decoded.Rules); err != nil {
			return fmt.Errorf("field %q: %w", "rules", err)
		}
	} else {
		return fmt.Errorf("missing required field %q", "rules")
	}

	if raw, present := object.Lookup("textProvider"); present {
		if err := (func(raw contract.Value, value **CatalogPluginIndex) error {
			return contract.Nullable(raw, value, contract.Decode[CatalogPluginIndex])
		})(raw, &decoded.TextProvider.Value); err != nil {
			return fmt.Errorf("field %q: %w", "textProvider", err)
		}

		decoded.TextProvider.Present = true
	}

	*value = decoded
	return nil
}

// RuleSpec represents the RuleSpec contract.
type RuleSpec struct {
	Name  *string    `json:"name"`
	Phase ParsePhase `json:"phase"`
}

func (value *RuleSpec) UnmarshalJSON(raw []byte) error {
	return value.DecodeContract(contract.JSON(raw))
}

func (value *RuleSpec) DecodeContract(raw contract.Value) error {
	object, err := contract.Object(raw)
	if err != nil {
		return err
	}

	var decoded RuleSpec

	if err := contract.Fields(object, "name", "phase"); err != nil {
		return err
	}

	if raw, present := object.Lookup("name"); present {
		if err := (func(raw contract.Value, value **string) error {
			return contract.Nullable(raw, value, contract.Decode[string])
		})(raw, &decoded.Name); err != nil {
			return fmt.Errorf("field %q: %w", "name", err)
		}
	} else {
		return fmt.Errorf("missing required field %q", "name")
	}

	if raw, present := object.Lookup("phase"); present {
		if err := (contract.Decode[ParsePhase])(raw, &decoded.Phase); err != nil {
			return fmt.Errorf("field %q: %w", "phase", err)
		}
	} else {
		return fmt.Errorf("missing required field %q", "phase")
	}

	*value = decoded
	return nil
}

// GrammarConfiguration A portable selection. The profile fixes the order independently of registration IDs.
type GrammarConfiguration struct {
	Order   string            `json:"order"`
	Plugins []PluginSelection `json:"plugins"`
}

func (value *GrammarConfiguration) UnmarshalJSON(raw []byte) error {
	return value.DecodeContract(contract.JSON(raw))
}

func (value *GrammarConfiguration) DecodeContract(raw contract.Value) error {
	object, err := contract.Object(raw)
	if err != nil {
		return err
	}

	var decoded GrammarConfiguration

	if err := contract.Fields(object, "order", "plugins"); err != nil {
		return err
	}

	if raw, present := object.Lookup("order"); present {
		if err := (contract.Decode[string])(raw, &decoded.Order); err != nil {
			return fmt.Errorf("field %q: %w", "order", err)
		}
	} else {
		return fmt.Errorf("missing required field %q", "order")
	}

	if raw, present := object.Lookup("plugins"); present {
		if err := (func(raw contract.Value, value *[]PluginSelection) error {
			if err := contract.Array(raw, value, contract.Decode[PluginSelection]); err != nil {
				return err
			}

			return nil
		})(raw, &decoded.Plugins); err != nil {
			return fmt.Errorf("field %q: %w", "plugins", err)
		}
	} else {
		return fmt.Errorf("missing required field %q", "plugins")
	}

	*value = decoded
	return nil
}

// PluginSelection represents the PluginSelection contract.
type PluginSelection struct {
	Plugin  string                         `json:"plugin"`
	Variant contract.NullableField[string] `json:"variant,omitzero"`
}

func (value *PluginSelection) UnmarshalJSON(raw []byte) error {
	return value.DecodeContract(contract.JSON(raw))
}

func (value *PluginSelection) DecodeContract(raw contract.Value) error {
	object, err := contract.Object(raw)
	if err != nil {
		return err
	}

	var decoded PluginSelection

	if err := contract.Fields(object, "plugin", "variant"); err != nil {
		return err
	}

	if raw, present := object.Lookup("plugin"); present {
		if err := (contract.Decode[string])(raw, &decoded.Plugin); err != nil {
			return fmt.Errorf("field %q: %w", "plugin", err)
		}
	} else {
		return fmt.Errorf("missing required field %q", "plugin")
	}

	if raw, present := object.Lookup("variant"); present {
		if err := (func(raw contract.Value, value **string) error {
			return contract.Nullable(raw, value, contract.Decode[string])
		})(raw, &decoded.Variant.Value); err != nil {
			return fmt.Errorf("field %q: %w", "variant", err)
		}

		decoded.Variant.Present = true
	}

	*value = decoded
	return nil
}

// SyntaxRecords represents the SyntaxRecords contract.
type SyntaxRecords struct {
	Detached []SyntaxMarker  `json:"detached"`
	Nodes    []*SourceSyntax `json:"nodes"`
}

func (value *SyntaxRecords) UnmarshalJSON(raw []byte) error {
	return value.DecodeContract(contract.JSON(raw))
}

func (value *SyntaxRecords) DecodeContract(raw contract.Value) error {
	object, err := contract.Object(raw)
	if err != nil {
		return err
	}

	var decoded SyntaxRecords

	if err := contract.Fields(object, "detached", "nodes"); err != nil {
		return err
	}

	if raw, present := object.Lookup("detached"); present {
		if err := (func(raw contract.Value, value *[]SyntaxMarker) error {
			if err := contract.Array(raw, value, contract.Decode[SyntaxMarker]); err != nil {
				return err
			}

			return nil
		})(raw, &decoded.Detached); err != nil {
			return fmt.Errorf("field %q: %w", "detached", err)
		}
	} else {
		return fmt.Errorf("missing required field %q", "detached")
	}

	if raw, present := object.Lookup("nodes"); present {
		if err := (func(raw contract.Value, value *[]*SourceSyntax) error {
			if err := contract.Array(raw, value, func(raw contract.Value, value **SourceSyntax) error {
				return contract.Nullable(raw, value, contract.Decode[SourceSyntax])
			}); err != nil {
				return err
			}

			return nil
		})(raw, &decoded.Nodes); err != nil {
			return fmt.Errorf("field %q: %w", "nodes", err)
		}
	} else {
		return fmt.Errorf("missing required field %q", "nodes")
	}

	*value = decoded
	return nil
}

// SourceSyntax represents the SourceSyntax contract.
type SourceSyntax struct {
	Content []SyntaxSpan   `json:"content"`
	Markers []SyntaxMarker `json:"markers"`
}

func (value *SourceSyntax) UnmarshalJSON(raw []byte) error {
	return value.DecodeContract(contract.JSON(raw))
}

func (value *SourceSyntax) DecodeContract(raw contract.Value) error {
	object, err := contract.Object(raw)
	if err != nil {
		return err
	}

	var decoded SourceSyntax

	if err := contract.Fields(object, "content", "markers"); err != nil {
		return err
	}

	if raw, present := object.Lookup("content"); present {
		if err := (func(raw contract.Value, value *[]SyntaxSpan) error {
			if err := contract.Array(raw, value, contract.Decode[SyntaxSpan]); err != nil {
				return err
			}

			return nil
		})(raw, &decoded.Content); err != nil {
			return fmt.Errorf("field %q: %w", "content", err)
		}
	} else {
		return fmt.Errorf("missing required field %q", "content")
	}

	if raw, present := object.Lookup("markers"); present {
		if err := (func(raw contract.Value, value *[]SyntaxMarker) error {
			if err := contract.Array(raw, value, contract.Decode[SyntaxMarker]); err != nil {
				return err
			}

			return nil
		})(raw, &decoded.Markers); err != nil {
			return fmt.Errorf("field %q: %w", "markers", err)
		}
	} else {
		return fmt.Errorf("missing required field %q", "markers")
	}

	*value = decoded
	return nil
}

// SyntaxMarker represents the SyntaxMarker contract.
type SyntaxMarker struct {
	Open       *SyntaxMarkerOpen
	Close      *SyntaxMarkerClose
	Prefix     *SyntaxMarkerPrefix
	Info       *SyntaxMarkerInfo
	Separator  *SyntaxMarkerSeparator
	Definition *SyntaxMarkerDefinition
}

type SyntaxMarkerOpen struct {
	Spans []SyntaxSpan `json:"spans"`
}

type SyntaxMarkerClose struct {
	Spans []SyntaxSpan `json:"spans"`
}

type SyntaxMarkerPrefix struct {
	Columns uint32       `json:"columns"`
	Spans   []SyntaxSpan `json:"spans"`
	Text    string       `json:"text"`
}

type SyntaxMarkerInfo struct {
	Spans []SyntaxSpan `json:"spans"`
}

type SyntaxMarkerSeparator struct {
	Spans []SyntaxSpan `json:"spans"`
}

type SyntaxMarkerDefinition struct {
	Spans []SyntaxSpan `json:"spans"`
}

func (value *SyntaxMarker) UnmarshalJSON(raw []byte) error {
	return value.DecodeContract(contract.JSON(raw))
}

func (value *SyntaxMarker) DecodeContract(raw contract.Value) error {
	object, err := contract.Object(raw)
	if err != nil {
		return err
	}

	var tag string
	tagValue, _ := object.Lookup("kind")
	if err := contract.Decode(tagValue, &tag); err != nil {
		return err
	}

	switch tag {
	case "open":
		var decoded SyntaxMarkerOpen

		if err := contract.Fields(object, "kind", "spans"); err != nil {
			return err
		}

		if raw, present := object.Lookup("spans"); present {
			if err := (func(raw contract.Value, value *[]SyntaxSpan) error {
				if err := contract.Array(raw, value, contract.Decode[SyntaxSpan]); err != nil {
					return err
				}

				return nil
			})(raw, &decoded.Spans); err != nil {
				return fmt.Errorf("field %q: %w", "spans", err)
			}
		} else {
			return fmt.Errorf("missing required field %q", "spans")
		}

		*value = SyntaxMarker{Open: &decoded}
		return nil

	case "close":
		var decoded SyntaxMarkerClose

		if err := contract.Fields(object, "kind", "spans"); err != nil {
			return err
		}

		if raw, present := object.Lookup("spans"); present {
			if err := (func(raw contract.Value, value *[]SyntaxSpan) error {
				if err := contract.Array(raw, value, contract.Decode[SyntaxSpan]); err != nil {
					return err
				}

				return nil
			})(raw, &decoded.Spans); err != nil {
				return fmt.Errorf("field %q: %w", "spans", err)
			}
		} else {
			return fmt.Errorf("missing required field %q", "spans")
		}

		*value = SyntaxMarker{Close: &decoded}
		return nil

	case "prefix":
		var decoded SyntaxMarkerPrefix

		if err := contract.Fields(object, "kind", "columns", "spans", "text"); err != nil {
			return err
		}

		if raw, present := object.Lookup("columns"); present {
			if err := (func(raw contract.Value, value *uint32) error {
				if err := contract.Decode(raw, value); err != nil {
					return err
				}

				if *value < 0 || *value > 4294967295 {
					return fmt.Errorf("number outside schema range")
				}

				return nil
			})(raw, &decoded.Columns); err != nil {
				return fmt.Errorf("field %q: %w", "columns", err)
			}
		} else {
			return fmt.Errorf("missing required field %q", "columns")
		}

		if raw, present := object.Lookup("spans"); present {
			if err := (func(raw contract.Value, value *[]SyntaxSpan) error {
				if err := contract.Array(raw, value, contract.Decode[SyntaxSpan]); err != nil {
					return err
				}

				return nil
			})(raw, &decoded.Spans); err != nil {
				return fmt.Errorf("field %q: %w", "spans", err)
			}
		} else {
			return fmt.Errorf("missing required field %q", "spans")
		}

		if raw, present := object.Lookup("text"); present {
			if err := (contract.Decode[string])(raw, &decoded.Text); err != nil {
				return fmt.Errorf("field %q: %w", "text", err)
			}
		} else {
			return fmt.Errorf("missing required field %q", "text")
		}

		*value = SyntaxMarker{Prefix: &decoded}
		return nil

	case "info":
		var decoded SyntaxMarkerInfo

		if err := contract.Fields(object, "kind", "spans"); err != nil {
			return err
		}

		if raw, present := object.Lookup("spans"); present {
			if err := (func(raw contract.Value, value *[]SyntaxSpan) error {
				if err := contract.Array(raw, value, contract.Decode[SyntaxSpan]); err != nil {
					return err
				}

				return nil
			})(raw, &decoded.Spans); err != nil {
				return fmt.Errorf("field %q: %w", "spans", err)
			}
		} else {
			return fmt.Errorf("missing required field %q", "spans")
		}

		*value = SyntaxMarker{Info: &decoded}
		return nil

	case "separator":
		var decoded SyntaxMarkerSeparator

		if err := contract.Fields(object, "kind", "spans"); err != nil {
			return err
		}

		if raw, present := object.Lookup("spans"); present {
			if err := (func(raw contract.Value, value *[]SyntaxSpan) error {
				if err := contract.Array(raw, value, contract.Decode[SyntaxSpan]); err != nil {
					return err
				}

				return nil
			})(raw, &decoded.Spans); err != nil {
				return fmt.Errorf("field %q: %w", "spans", err)
			}
		} else {
			return fmt.Errorf("missing required field %q", "spans")
		}

		*value = SyntaxMarker{Separator: &decoded}
		return nil

	case "definition":
		var decoded SyntaxMarkerDefinition

		if err := contract.Fields(object, "kind", "spans"); err != nil {
			return err
		}

		if raw, present := object.Lookup("spans"); present {
			if err := (func(raw contract.Value, value *[]SyntaxSpan) error {
				if err := contract.Array(raw, value, contract.Decode[SyntaxSpan]); err != nil {
					return err
				}

				return nil
			})(raw, &decoded.Spans); err != nil {
				return fmt.Errorf("field %q: %w", "spans", err)
			}
		} else {
			return fmt.Errorf("missing required field %q", "spans")
		}

		*value = SyntaxMarker{Definition: &decoded}
		return nil
	}

	return fmt.Errorf("unknown union tag %q", tag)
}

func (value SyntaxMarker) MarshalJSON() ([]byte, error) {
	count := 0

	if value.Open != nil {
		count++
	}

	if value.Close != nil {
		count++
	}

	if value.Prefix != nil {
		count++
	}

	if value.Info != nil {
		count++
	}

	if value.Separator != nil {
		count++
	}

	if value.Definition != nil {
		count++
	}

	if count != 1 {
		return nil, fmt.Errorf("union requires exactly one variant")
	}

	var raw []byte
	var err error

	if value.Open != nil {
		raw, err = json.Marshal(struct {
			Kind string `json:"kind"`
			*SyntaxMarkerOpen
		}{Kind: "open", SyntaxMarkerOpen: value.Open})
	}

	if value.Close != nil {
		raw, err = json.Marshal(struct {
			Kind string `json:"kind"`
			*SyntaxMarkerClose
		}{Kind: "close", SyntaxMarkerClose: value.Close})
	}

	if value.Prefix != nil {
		raw, err = json.Marshal(struct {
			Kind string `json:"kind"`
			*SyntaxMarkerPrefix
		}{Kind: "prefix", SyntaxMarkerPrefix: value.Prefix})
	}

	if value.Info != nil {
		raw, err = json.Marshal(struct {
			Kind string `json:"kind"`
			*SyntaxMarkerInfo
		}{Kind: "info", SyntaxMarkerInfo: value.Info})
	}

	if value.Separator != nil {
		raw, err = json.Marshal(struct {
			Kind string `json:"kind"`
			*SyntaxMarkerSeparator
		}{Kind: "separator", SyntaxMarkerSeparator: value.Separator})
	}

	if value.Definition != nil {
		raw, err = json.Marshal(struct {
			Kind string `json:"kind"`
			*SyntaxMarkerDefinition
		}{Kind: "definition", SyntaxMarkerDefinition: value.Definition})
	}

	if err != nil {
		return nil, err
	}

	var checked SyntaxMarker
	if err := json.Unmarshal(raw, &checked); err != nil {
		return nil, err
	}

	return raw, nil
}

// SyntaxSpan represents the SyntaxSpan contract.
type SyntaxSpan struct {
	End   uint32 `json:"end"`
	Start uint32 `json:"start"`
}

func (value *SyntaxSpan) UnmarshalJSON(raw []byte) error {
	return value.DecodeContract(contract.JSON(raw))
}

func (value *SyntaxSpan) DecodeContract(raw contract.Value) error {
	object, err := contract.Object(raw)
	if err != nil {
		return err
	}

	var decoded SyntaxSpan

	if err := contract.Fields(object, "end", "start"); err != nil {
		return err
	}

	if raw, present := object.Lookup("end"); present {
		if err := (func(raw contract.Value, value *uint32) error {
			if err := contract.Decode(raw, value); err != nil {
				return err
			}

			if *value < 0 || *value > 4294967295 {
				return fmt.Errorf("number outside schema range")
			}

			return nil
		})(raw, &decoded.End); err != nil {
			return fmt.Errorf("field %q: %w", "end", err)
		}
	} else {
		return fmt.Errorf("missing required field %q", "end")
	}

	if raw, present := object.Lookup("start"); present {
		if err := (func(raw contract.Value, value *uint32) error {
			if err := contract.Decode(raw, value); err != nil {
				return err
			}

			if *value < 0 || *value > 4294967295 {
				return fmt.Errorf("number outside schema range")
			}

			return nil
		})(raw, &decoded.Start); err != nil {
			return fmt.Errorf("field %q: %w", "start", err)
		}
	} else {
		return fmt.Errorf("missing required field %q", "start")
	}

	*value = decoded
	return nil
}
