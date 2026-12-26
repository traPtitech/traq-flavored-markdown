// Code generated from Rust contracts. DO NOT EDIT.

package traqruntime

import (
	"encoding/json"
	"fmt"
	"github.com/traPtitech/traq-flavored-markdown/packages/core/go/contract"
)

// MessageExtraction represents the MessageExtraction contract.
type MessageExtraction struct {
	Attachments     []string   `json:"attachments"`
	Citations       []string   `json:"citations"`
	MessageMarkdown string     `json:"messageMarkdown"`
	References      References `json:"references"`
}

func (value *MessageExtraction) UnmarshalJSON(raw []byte) error {
	object, err := contract.Object(raw)
	if err != nil {
		return err
	}

	type wire MessageExtraction
	var decoded wire

	if err := contract.Fields(object, "attachments", "citations", "messageMarkdown", "references"); err != nil {
		return err
	}

	if raw, present := object["attachments"]; present {
		if err := (func(raw json.RawMessage, value *[]string) error {
			if err := contract.Array(raw, value, contract.Decode[string]); err != nil {
				return err
			}

			return nil
		})(raw, &decoded.Attachments); err != nil {
			return fmt.Errorf("field %q: %w", "attachments", err)
		}
	} else {
		return fmt.Errorf("missing required field %q", "attachments")
	}

	if raw, present := object["citations"]; present {
		if err := (func(raw json.RawMessage, value *[]string) error {
			if err := contract.Array(raw, value, contract.Decode[string]); err != nil {
				return err
			}

			return nil
		})(raw, &decoded.Citations); err != nil {
			return fmt.Errorf("field %q: %w", "citations", err)
		}
	} else {
		return fmt.Errorf("missing required field %q", "citations")
	}

	if raw, present := object["messageMarkdown"]; present {
		if err := (contract.Decode[string])(raw, &decoded.MessageMarkdown); err != nil {
			return fmt.Errorf("field %q: %w", "messageMarkdown", err)
		}
	} else {
		return fmt.Errorf("missing required field %q", "messageMarkdown")
	}

	if raw, present := object["references"]; present {
		if err := (contract.Decode[References])(raw, &decoded.References); err != nil {
			return fmt.Errorf("field %q: %w", "references", err)
		}
	} else {
		return fmt.Errorf("missing required field %q", "references")
	}

	*value = MessageExtraction(decoded)
	return nil
}

// EmbeddedInfo represents the EmbeddedInfo contract.
type EmbeddedInfo struct {
	ID   string       `json:"id"`
	Raw  string       `json:"raw"`
	Type EmbeddedKind `json:"type"`
}

func (value *EmbeddedInfo) UnmarshalJSON(raw []byte) error {
	object, err := contract.Object(raw)
	if err != nil {
		return err
	}

	type wire EmbeddedInfo
	var decoded wire

	if err := contract.Fields(object, "id", "raw", "type"); err != nil {
		return err
	}

	if raw, present := object["id"]; present {
		if err := (contract.Decode[string])(raw, &decoded.ID); err != nil {
			return fmt.Errorf("field %q: %w", "id", err)
		}
	} else {
		return fmt.Errorf("missing required field %q", "id")
	}

	if raw, present := object["raw"]; present {
		if err := (contract.Decode[string])(raw, &decoded.Raw); err != nil {
			return fmt.Errorf("field %q: %w", "raw", err)
		}
	} else {
		return fmt.Errorf("missing required field %q", "raw")
	}

	if raw, present := object["type"]; present {
		if err := (contract.Decode[EmbeddedKind])(raw, &decoded.Type); err != nil {
			return fmt.Errorf("field %q: %w", "type", err)
		}
	} else {
		return fmt.Errorf("missing required field %q", "type")
	}

	*value = EmbeddedInfo(decoded)
	return nil
}

// EmbeddedKind represents the EmbeddedKind contract.
type EmbeddedKind string

const (
	EmbeddedKindUser    EmbeddedKind = "user"
	EmbeddedKindGroup   EmbeddedKind = "group"
	EmbeddedKindChannel EmbeddedKind = "channel"
	EmbeddedKindFile    EmbeddedKind = "file"
	EmbeddedKindMessage EmbeddedKind = "message"
)

func (value *EmbeddedKind) UnmarshalJSON(raw []byte) error {
	var decoded string
	if err := contract.Decode(raw, &decoded); err != nil {
		return err
	}

	if err := contract.Enum(decoded, "user", "group", "channel", "file", "message"); err != nil {
		return err
	}

	*value = EmbeddedKind(decoded)
	return nil
}

func (value EmbeddedKind) MarshalJSON() ([]byte, error) {
	if err := contract.Enum(string(value), "user", "group", "channel", "file", "message"); err != nil {
		return nil, err
	}

	return json.Marshal(string(value))
}

// References represents the References contract.
type References struct {
	ChannelLinks  []string       `json:"channelLinks"`
	Embeddings    []EmbeddedInfo `json:"embeddings"`
	GroupMentions []string       `json:"groupMentions"`
	Mentions      []string       `json:"mentions"`
}

func (value *References) UnmarshalJSON(raw []byte) error {
	object, err := contract.Object(raw)
	if err != nil {
		return err
	}

	type wire References
	var decoded wire

	if err := contract.Fields(object, "channelLinks", "embeddings", "groupMentions", "mentions"); err != nil {
		return err
	}

	if raw, present := object["channelLinks"]; present {
		if err := (func(raw json.RawMessage, value *[]string) error {
			if err := contract.Array(raw, value, contract.Decode[string]); err != nil {
				return err
			}

			return nil
		})(raw, &decoded.ChannelLinks); err != nil {
			return fmt.Errorf("field %q: %w", "channelLinks", err)
		}
	} else {
		return fmt.Errorf("missing required field %q", "channelLinks")
	}

	if raw, present := object["embeddings"]; present {
		if err := (func(raw json.RawMessage, value *[]EmbeddedInfo) error {
			if err := contract.Array(raw, value, contract.Decode[EmbeddedInfo]); err != nil {
				return err
			}

			return nil
		})(raw, &decoded.Embeddings); err != nil {
			return fmt.Errorf("field %q: %w", "embeddings", err)
		}
	} else {
		return fmt.Errorf("missing required field %q", "embeddings")
	}

	if raw, present := object["groupMentions"]; present {
		if err := (func(raw json.RawMessage, value *[]string) error {
			if err := contract.Array(raw, value, contract.Decode[string]); err != nil {
				return err
			}

			return nil
		})(raw, &decoded.GroupMentions); err != nil {
			return fmt.Errorf("field %q: %w", "groupMentions", err)
		}
	} else {
		return fmt.Errorf("missing required field %q", "groupMentions")
	}

	if raw, present := object["mentions"]; present {
		if err := (func(raw json.RawMessage, value *[]string) error {
			if err := contract.Array(raw, value, contract.Decode[string]); err != nil {
				return err
			}

			return nil
		})(raw, &decoded.Mentions); err != nil {
			return fmt.Errorf("field %q: %w", "mentions", err)
		}
	} else {
		return fmt.Errorf("missing required field %q", "mentions")
	}

	*value = References(decoded)
	return nil
}

// MessageExtractorOptions represents the MessageExtractorOptions contract.
type MessageExtractorOptions struct {
	Origin string `json:"origin,omitempty"`
}

func (value *MessageExtractorOptions) UnmarshalJSON(raw []byte) error {
	object, err := contract.Object(raw)
	if err != nil {
		return err
	}

	type wire MessageExtractorOptions
	var decoded wire

	if err := contract.Fields(object, "origin"); err != nil {
		return err
	}

	if raw, present := object["origin"]; present {
		if err := (contract.Decode[string])(raw, &decoded.Origin); err != nil {
			return fmt.Errorf("field %q: %w", "origin", err)
		}
	} else {
		if err := (contract.Decode[string])(json.RawMessage("\"\""), &decoded.Origin); err != nil {
			return err
		}
	}

	*value = MessageExtractorOptions(decoded)
	return nil
}

// PlainTextRendererOptions represents the PlainTextRendererOptions contract.
type PlainTextRendererOptions struct {
	Origin     string           `json:"origin,omitempty"`
	Whitespace WhitespacePolicy `json:"whitespace,omitempty"`
}

func (value *PlainTextRendererOptions) UnmarshalJSON(raw []byte) error {
	object, err := contract.Object(raw)
	if err != nil {
		return err
	}

	type wire PlainTextRendererOptions
	var decoded wire

	if err := contract.Fields(object, "origin", "whitespace"); err != nil {
		return err
	}

	if raw, present := object["origin"]; present {
		if err := (contract.Decode[string])(raw, &decoded.Origin); err != nil {
			return fmt.Errorf("field %q: %w", "origin", err)
		}
	} else {
		if err := (contract.Decode[string])(json.RawMessage("\"\""), &decoded.Origin); err != nil {
			return err
		}
	}

	if raw, present := object["whitespace"]; present {
		if err := (contract.Decode[WhitespacePolicy])(raw, &decoded.Whitespace); err != nil {
			return fmt.Errorf("field %q: %w", "whitespace", err)
		}
	} else {
		if err := (contract.Decode[WhitespacePolicy])(json.RawMessage("\"collapse\""), &decoded.Whitespace); err != nil {
			return err
		}
	}

	*value = PlainTextRendererOptions(decoded)
	return nil
}

// WhitespacePolicy represents the WhitespacePolicy contract.
type WhitespacePolicy string

const (
	WhitespacePolicyPreserve WhitespacePolicy = "preserve"
	WhitespacePolicyCollapse WhitespacePolicy = "collapse"
)

func (value *WhitespacePolicy) UnmarshalJSON(raw []byte) error {
	var decoded string
	if err := contract.Decode(raw, &decoded); err != nil {
		return err
	}

	if err := contract.Enum(decoded, "preserve", "collapse"); err != nil {
		return err
	}

	*value = WhitespacePolicy(decoded)
	return nil
}

func (value WhitespacePolicy) MarshalJSON() ([]byte, error) {
	if err := contract.Enum(string(value), "preserve", "collapse"); err != nil {
		return nil, err
	}

	return json.Marshal(string(value))
}

// ProjectionOptions represents the ProjectionOptions contract.
type ProjectionOptions struct {
	Ast    bool                 `json:"ast"`
	Jobs   []DocumentProjection `json:"jobs"`
	Syntax bool                 `json:"syntax,omitempty"`
}

func (value *ProjectionOptions) UnmarshalJSON(raw []byte) error {
	object, err := contract.Object(raw)
	if err != nil {
		return err
	}

	type wire ProjectionOptions
	var decoded wire

	if err := contract.Fields(object, "ast", "jobs", "syntax"); err != nil {
		return err
	}

	if raw, present := object["ast"]; present {
		if err := (contract.Decode[bool])(raw, &decoded.Ast); err != nil {
			return fmt.Errorf("field %q: %w", "ast", err)
		}
	} else {
		return fmt.Errorf("missing required field %q", "ast")
	}

	if raw, present := object["jobs"]; present {
		if err := (func(raw json.RawMessage, value *[]DocumentProjection) error {
			if err := contract.Array(raw, value, contract.Decode[DocumentProjection]); err != nil {
				return err
			}

			return nil
		})(raw, &decoded.Jobs); err != nil {
			return fmt.Errorf("field %q: %w", "jobs", err)
		}
	} else {
		return fmt.Errorf("missing required field %q", "jobs")
	}

	if raw, present := object["syntax"]; present {
		if err := (contract.Decode[bool])(raw, &decoded.Syntax); err != nil {
			return fmt.Errorf("field %q: %w", "syntax", err)
		}
	} else {
		if err := (contract.Decode[bool])(json.RawMessage("false"), &decoded.Syntax); err != nil {
			return err
		}
	}

	*value = ProjectionOptions(decoded)
	return nil
}

// DocumentProjection represents the DocumentProjection contract.
type DocumentProjection struct {
	Extract                *DocumentProjectionExtract
	PlainText              *DocumentProjectionPlainText
	PlanReferenceEmbedding *DocumentProjectionPlanReferenceEmbedding
	UnembedReferences      *DocumentProjectionUnembedReferences
}

type DocumentProjectionExtract struct {
	Options MessageExtractorOptions `json:"options"`
}

type DocumentProjectionPlainText struct {
	Options PlainTextRendererOptions `json:"options"`
}

type DocumentProjectionPlanReferenceEmbedding struct {
}

type DocumentProjectionUnembedReferences struct {
}

func (value *DocumentProjection) UnmarshalJSON(raw []byte) error {
	object, err := contract.Object(raw)
	if err != nil {
		return err
	}

	var tag string
	if err := contract.Decode(object["kind"], &tag); err != nil {
		return err
	}

	switch tag {
	case "extract":
		var decoded DocumentProjectionExtract

		if err := contract.Fields(object, "kind", "options"); err != nil {
			return err
		}

		if raw, present := object["options"]; present {
			if err := (contract.Decode[MessageExtractorOptions])(raw, &decoded.Options); err != nil {
				return fmt.Errorf("field %q: %w", "options", err)
			}
		} else {
			return fmt.Errorf("missing required field %q", "options")
		}

		*value = DocumentProjection{Extract: &decoded}
		return nil

	case "plainText":
		var decoded DocumentProjectionPlainText

		if err := contract.Fields(object, "kind", "options"); err != nil {
			return err
		}

		if raw, present := object["options"]; present {
			if err := (contract.Decode[PlainTextRendererOptions])(raw, &decoded.Options); err != nil {
				return fmt.Errorf("field %q: %w", "options", err)
			}
		} else {
			return fmt.Errorf("missing required field %q", "options")
		}

		*value = DocumentProjection{PlainText: &decoded}
		return nil

	case "planReferenceEmbedding":
		var decoded DocumentProjectionPlanReferenceEmbedding

		if err := contract.Fields(object, "kind"); err != nil {
			return err
		}

		*value = DocumentProjection{PlanReferenceEmbedding: &decoded}
		return nil

	case "unembedReferences":
		var decoded DocumentProjectionUnembedReferences

		if err := contract.Fields(object, "kind"); err != nil {
			return err
		}

		*value = DocumentProjection{UnembedReferences: &decoded}
		return nil
	}

	return fmt.Errorf("unknown union tag %q", tag)
}

func (value DocumentProjection) MarshalJSON() ([]byte, error) {
	count := 0

	if value.Extract != nil {
		count++
	}

	if value.PlainText != nil {
		count++
	}

	if value.PlanReferenceEmbedding != nil {
		count++
	}

	if value.UnembedReferences != nil {
		count++
	}

	if count != 1 {
		return nil, fmt.Errorf("union requires exactly one variant")
	}

	var raw []byte
	var err error

	if value.Extract != nil {
		raw, err = json.Marshal(struct {
			Kind string `json:"kind"`
			*DocumentProjectionExtract
		}{Kind: "extract", DocumentProjectionExtract: value.Extract})
	}

	if value.PlainText != nil {
		raw, err = json.Marshal(struct {
			Kind string `json:"kind"`
			*DocumentProjectionPlainText
		}{Kind: "plainText", DocumentProjectionPlainText: value.PlainText})
	}

	if value.PlanReferenceEmbedding != nil {
		raw, err = json.Marshal(struct {
			Kind string `json:"kind"`
			*DocumentProjectionPlanReferenceEmbedding
		}{Kind: "planReferenceEmbedding", DocumentProjectionPlanReferenceEmbedding: value.PlanReferenceEmbedding})
	}

	if value.UnembedReferences != nil {
		raw, err = json.Marshal(struct {
			Kind string `json:"kind"`
			*DocumentProjectionUnembedReferences
		}{Kind: "unembedReferences", DocumentProjectionUnembedReferences: value.UnembedReferences})
	}

	if err != nil {
		return nil, err
	}

	var checked DocumentProjection
	if err := json.Unmarshal(raw, &checked); err != nil {
		return nil, err
	}

	return raw, nil
}

// wireReferenceEmbeddingPlan represents the ReferenceEmbeddingPlan contract.
type wireReferenceEmbeddingPlan struct {
	Candidates []wireReferenceEmbeddingCandidate `json:"candidates"`
}

func (value *wireReferenceEmbeddingPlan) UnmarshalJSON(raw []byte) error {
	object, err := contract.Object(raw)
	if err != nil {
		return err
	}

	type wire wireReferenceEmbeddingPlan
	var decoded wire

	if err := contract.Fields(object, "candidates"); err != nil {
		return err
	}

	if raw, present := object["candidates"]; present {
		if err := (func(raw json.RawMessage, value *[]wireReferenceEmbeddingCandidate) error {
			if err := contract.Array(raw, value, contract.Decode[wireReferenceEmbeddingCandidate]); err != nil {
				return err
			}

			return nil
		})(raw, &decoded.Candidates); err != nil {
			return fmt.Errorf("field %q: %w", "candidates", err)
		}
	} else {
		return fmt.Errorf("missing required field %q", "candidates")
	}

	*value = wireReferenceEmbeddingPlan(decoded)
	return nil
}

// wireReferenceEmbeddingCandidate represents the ReferenceEmbeddingCandidate contract.
type wireReferenceEmbeddingCandidate struct {
	End   uint32            `json:"end"`
	Kind  wireReferenceKind `json:"kind"`
	Name  string            `json:"name"`
	Raw   string            `json:"raw"`
	Start uint32            `json:"start"`
}

func (value *wireReferenceEmbeddingCandidate) UnmarshalJSON(raw []byte) error {
	object, err := contract.Object(raw)
	if err != nil {
		return err
	}

	type wire wireReferenceEmbeddingCandidate
	var decoded wire

	if err := contract.Fields(object, "end", "kind", "name", "raw", "start"); err != nil {
		return err
	}

	if raw, present := object["end"]; present {
		if err := (func(raw json.RawMessage, value *uint32) error {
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

	if raw, present := object["kind"]; present {
		if err := (contract.Decode[wireReferenceKind])(raw, &decoded.Kind); err != nil {
			return fmt.Errorf("field %q: %w", "kind", err)
		}
	} else {
		return fmt.Errorf("missing required field %q", "kind")
	}

	if raw, present := object["name"]; present {
		if err := (contract.Decode[string])(raw, &decoded.Name); err != nil {
			return fmt.Errorf("field %q: %w", "name", err)
		}
	} else {
		return fmt.Errorf("missing required field %q", "name")
	}

	if raw, present := object["raw"]; present {
		if err := (contract.Decode[string])(raw, &decoded.Raw); err != nil {
			return fmt.Errorf("field %q: %w", "raw", err)
		}
	} else {
		return fmt.Errorf("missing required field %q", "raw")
	}

	if raw, present := object["start"]; present {
		if err := (func(raw json.RawMessage, value *uint32) error {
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

	*value = wireReferenceEmbeddingCandidate(decoded)
	return nil
}

// wireReferenceKind represents the ReferenceKind contract.
type wireReferenceKind string

const (
	wireReferenceKindUser    wireReferenceKind = "user"
	wireReferenceKindGroup   wireReferenceKind = "group"
	wireReferenceKindChannel wireReferenceKind = "channel"
)

func (value *wireReferenceKind) UnmarshalJSON(raw []byte) error {
	var decoded string
	if err := contract.Decode(raw, &decoded); err != nil {
		return err
	}

	if err := contract.Enum(decoded, "user", "group", "channel"); err != nil {
		return err
	}

	*value = wireReferenceKind(decoded)
	return nil
}

func (value wireReferenceKind) MarshalJSON() ([]byte, error) {
	if err := contract.Enum(string(value), "user", "group", "channel"); err != nil {
		return nil, err
	}

	return json.Marshal(string(value))
}
