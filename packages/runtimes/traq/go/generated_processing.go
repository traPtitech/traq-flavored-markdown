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

// wireParserOptions represents the ParserOptions contract.
type wireParserOptions struct {
	Document wireDocumentOutput       `json:"document"`
	Jobs     []wireDocumentProjection `json:"jobs"`
}

func (value *wireParserOptions) UnmarshalJSON(raw []byte) error {
	object, err := contract.Object(raw)
	if err != nil {
		return err
	}

	type wire wireParserOptions
	var decoded wire

	if err := contract.Fields(object, "document", "jobs"); err != nil {
		return err
	}

	if raw, present := object["document"]; present {
		if err := (contract.Decode[wireDocumentOutput])(raw, &decoded.Document); err != nil {
			return fmt.Errorf("field %q: %w", "document", err)
		}
	} else {
		return fmt.Errorf("missing required field %q", "document")
	}

	if raw, present := object["jobs"]; present {
		if err := (func(raw json.RawMessage, value *[]wireDocumentProjection) error {
			if err := contract.Array(raw, value, contract.Decode[wireDocumentProjection]); err != nil {
				return err
			}

			return nil
		})(raw, &decoded.Jobs); err != nil {
			return fmt.Errorf("field %q: %w", "jobs", err)
		}
	} else {
		return fmt.Errorf("missing required field %q", "jobs")
	}

	*value = wireParserOptions(decoded)
	return nil
}

// wireDocumentOutput represents the DocumentOutput contract.
type wireDocumentOutput string

const (
	wireDocumentOutputOmit       wireDocumentOutput = "omit"
	wireDocumentOutputPlain      wireDocumentOutput = "plain"
	wireDocumentOutputWithSyntax wireDocumentOutput = "withSyntax"
)

func (value *wireDocumentOutput) UnmarshalJSON(raw []byte) error {
	var decoded string
	if err := contract.Decode(raw, &decoded); err != nil {
		return err
	}

	if err := contract.Enum(decoded, "omit", "plain", "withSyntax"); err != nil {
		return err
	}

	*value = wireDocumentOutput(decoded)
	return nil
}

func (value wireDocumentOutput) MarshalJSON() ([]byte, error) {
	if err := contract.Enum(string(value), "omit", "plain", "withSyntax"); err != nil {
		return nil, err
	}

	return json.Marshal(string(value))
}

// wireDocumentProjection represents the DocumentProjection contract.
type wireDocumentProjection struct {
	Extract                *wireDocumentProjectionExtract
	PlainText              *wireDocumentProjectionPlainText
	PlanReferenceEmbedding *wireDocumentProjectionPlanReferenceEmbedding
	UnembedReferences      *wireDocumentProjectionUnembedReferences
}

type wireDocumentProjectionExtract struct {
	Options MessageExtractorOptions `json:"options"`
}

type wireDocumentProjectionPlainText struct {
	Options PlainTextRendererOptions `json:"options"`
}

type wireDocumentProjectionPlanReferenceEmbedding struct {
}

type wireDocumentProjectionUnembedReferences struct {
}

func (value *wireDocumentProjection) UnmarshalJSON(raw []byte) error {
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
		var decoded wireDocumentProjectionExtract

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

		*value = wireDocumentProjection{Extract: &decoded}
		return nil

	case "plainText":
		var decoded wireDocumentProjectionPlainText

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

		*value = wireDocumentProjection{PlainText: &decoded}
		return nil

	case "planReferenceEmbedding":
		var decoded wireDocumentProjectionPlanReferenceEmbedding

		if err := contract.Fields(object, "kind"); err != nil {
			return err
		}

		*value = wireDocumentProjection{PlanReferenceEmbedding: &decoded}
		return nil

	case "unembedReferences":
		var decoded wireDocumentProjectionUnembedReferences

		if err := contract.Fields(object, "kind"); err != nil {
			return err
		}

		*value = wireDocumentProjection{UnembedReferences: &decoded}
		return nil
	}

	return fmt.Errorf("unknown union tag %q", tag)
}

func (value wireDocumentProjection) MarshalJSON() ([]byte, error) {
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
			*wireDocumentProjectionExtract
		}{Kind: "extract", wireDocumentProjectionExtract: value.Extract})
	}

	if value.PlainText != nil {
		raw, err = json.Marshal(struct {
			Kind string `json:"kind"`
			*wireDocumentProjectionPlainText
		}{Kind: "plainText", wireDocumentProjectionPlainText: value.PlainText})
	}

	if value.PlanReferenceEmbedding != nil {
		raw, err = json.Marshal(struct {
			Kind string `json:"kind"`
			*wireDocumentProjectionPlanReferenceEmbedding
		}{Kind: "planReferenceEmbedding", wireDocumentProjectionPlanReferenceEmbedding: value.PlanReferenceEmbedding})
	}

	if value.UnembedReferences != nil {
		raw, err = json.Marshal(struct {
			Kind string `json:"kind"`
			*wireDocumentProjectionUnembedReferences
		}{Kind: "unembedReferences", wireDocumentProjectionUnembedReferences: value.UnembedReferences})
	}

	if err != nil {
		return nil, err
	}

	var checked wireDocumentProjection
	if err := json.Unmarshal(raw, &checked); err != nil {
		return nil, err
	}

	return raw, nil
}

// PlainTextRendererOptions represents the PlainTextRendererOptions contract.
type PlainTextRendererOptions struct {
	AttachmentLabel *string           `json:"attachmentLabel,omitempty"`
	CitationLabel   *string           `json:"citationLabel,omitempty"`
	LineBreaks      *WhitespacePolicy `json:"lineBreaks,omitempty"`
	Origin          string            `json:"origin,omitempty"`
	Spoilers        SpoilerPolicy     `json:"spoilers,omitempty"`
	Whitespace      WhitespacePolicy  `json:"whitespace,omitempty"`
}

func (value *PlainTextRendererOptions) UnmarshalJSON(raw []byte) error {
	object, err := contract.Object(raw)
	if err != nil {
		return err
	}

	type wire PlainTextRendererOptions
	var decoded wire

	if err := contract.Fields(object, "attachmentLabel", "citationLabel", "lineBreaks", "origin", "spoilers", "whitespace"); err != nil {
		return err
	}

	if raw, present := object["attachmentLabel"]; present {
		if err := (func(raw json.RawMessage, value **string) error {
			return contract.Nullable(raw, value, contract.Decode[string])
		})(raw, &decoded.AttachmentLabel); err != nil {
			return fmt.Errorf("field %q: %w", "attachmentLabel", err)
		}
	} else {
		if err := (func(raw json.RawMessage, value **string) error {
			return contract.Nullable(raw, value, contract.Decode[string])
		})(json.RawMessage("null"), &decoded.AttachmentLabel); err != nil {
			return err
		}
	}

	if raw, present := object["citationLabel"]; present {
		if err := (func(raw json.RawMessage, value **string) error {
			return contract.Nullable(raw, value, contract.Decode[string])
		})(raw, &decoded.CitationLabel); err != nil {
			return fmt.Errorf("field %q: %w", "citationLabel", err)
		}
	} else {
		if err := (func(raw json.RawMessage, value **string) error {
			return contract.Nullable(raw, value, contract.Decode[string])
		})(json.RawMessage("null"), &decoded.CitationLabel); err != nil {
			return err
		}
	}

	if raw, present := object["lineBreaks"]; present {
		if err := (func(raw json.RawMessage, value **WhitespacePolicy) error {
			return contract.Nullable(raw, value, contract.Decode[WhitespacePolicy])
		})(raw, &decoded.LineBreaks); err != nil {
			return fmt.Errorf("field %q: %w", "lineBreaks", err)
		}
	} else {
		if err := (func(raw json.RawMessage, value **WhitespacePolicy) error {
			return contract.Nullable(raw, value, contract.Decode[WhitespacePolicy])
		})(json.RawMessage("null"), &decoded.LineBreaks); err != nil {
			return err
		}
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

	if raw, present := object["spoilers"]; present {
		if err := (contract.Decode[SpoilerPolicy])(raw, &decoded.Spoilers); err != nil {
			return fmt.Errorf("field %q: %w", "spoilers", err)
		}
	} else {
		if err := (contract.Decode[SpoilerPolicy])(json.RawMessage("\"mask\""), &decoded.Spoilers); err != nil {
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

// SpoilerPolicy represents the SpoilerPolicy contract.
type SpoilerPolicy string

const (
	SpoilerPolicyMask   SpoilerPolicy = "mask"
	SpoilerPolicyReveal SpoilerPolicy = "reveal"
)

func (value *SpoilerPolicy) UnmarshalJSON(raw []byte) error {
	var decoded string
	if err := contract.Decode(raw, &decoded); err != nil {
		return err
	}

	if err := contract.Enum(decoded, "mask", "reveal"); err != nil {
		return err
	}

	*value = SpoilerPolicy(decoded)
	return nil
}

func (value SpoilerPolicy) MarshalJSON() ([]byte, error) {
	if err := contract.Enum(string(value), "mask", "reveal"); err != nil {
		return nil, err
	}

	return json.Marshal(string(value))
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

// wireProcessorOptions represents the ProcessorOptions contract.
type wireProcessorOptions struct {
	Jobs []wireDocumentProjection `json:"jobs"`
}

func (value *wireProcessorOptions) UnmarshalJSON(raw []byte) error {
	object, err := contract.Object(raw)
	if err != nil {
		return err
	}

	type wire wireProcessorOptions
	var decoded wire

	if err := contract.Fields(object, "jobs"); err != nil {
		return err
	}

	if raw, present := object["jobs"]; present {
		if err := (func(raw json.RawMessage, value *[]wireDocumentProjection) error {
			if err := contract.Array(raw, value, contract.Decode[wireDocumentProjection]); err != nil {
				return err
			}

			return nil
		})(raw, &decoded.Jobs); err != nil {
			return fmt.Errorf("field %q: %w", "jobs", err)
		}
	} else {
		return fmt.Errorf("missing required field %q", "jobs")
	}

	*value = wireProcessorOptions(decoded)
	return nil
}

// wireReferenceEmbeddingPlan represents the ReferenceEmbeddingPlan contract.
type wireReferenceEmbeddingPlan struct {
	Targets []wireReferenceEmbeddingTarget `json:"targets"`
}

func (value *wireReferenceEmbeddingPlan) UnmarshalJSON(raw []byte) error {
	object, err := contract.Object(raw)
	if err != nil {
		return err
	}

	type wire wireReferenceEmbeddingPlan
	var decoded wire

	if err := contract.Fields(object, "targets"); err != nil {
		return err
	}

	if raw, present := object["targets"]; present {
		if err := (func(raw json.RawMessage, value *[]wireReferenceEmbeddingTarget) error {
			if err := contract.Array(raw, value, contract.Decode[wireReferenceEmbeddingTarget]); err != nil {
				return err
			}

			return nil
		})(raw, &decoded.Targets); err != nil {
			return fmt.Errorf("field %q: %w", "targets", err)
		}
	} else {
		return fmt.Errorf("missing required field %q", "targets")
	}

	*value = wireReferenceEmbeddingPlan(decoded)
	return nil
}

// wireReferenceEmbeddingPrefix represents the ReferenceEmbeddingPrefix contract.
type wireReferenceEmbeddingPrefix struct {
	Count uint32              `json:"count"`
	End   uint32              `json:"end"`
	Kinds []wireReferenceKind `json:"kinds"`
	Name  string              `json:"name"`
}

func (value *wireReferenceEmbeddingPrefix) UnmarshalJSON(raw []byte) error {
	object, err := contract.Object(raw)
	if err != nil {
		return err
	}

	type wire wireReferenceEmbeddingPrefix
	var decoded wire

	if err := contract.Fields(object, "count", "end", "kinds", "name"); err != nil {
		return err
	}

	if raw, present := object["count"]; present {
		if err := (func(raw json.RawMessage, value *uint32) error {
			if err := contract.Decode(raw, value); err != nil {
				return err
			}

			if *value < 1 || *value > 32 {
				return fmt.Errorf("number outside schema range")
			}

			return nil
		})(raw, &decoded.Count); err != nil {
			return fmt.Errorf("field %q: %w", "count", err)
		}
	} else {
		return fmt.Errorf("missing required field %q", "count")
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

	if raw, present := object["kinds"]; present {
		if err := (func(raw json.RawMessage, value *[]wireReferenceKind) error {
			if err := contract.Array(raw, value, contract.Decode[wireReferenceKind]); err != nil {
				return err
			}

			if len(*value) < 1 {
				return fmt.Errorf("array shorter than schema bound")
			}

			if len(*value) > 2 {
				return fmt.Errorf("array longer than schema bound")
			}

			return nil
		})(raw, &decoded.Kinds); err != nil {
			return fmt.Errorf("field %q: %w", "kinds", err)
		}
	} else {
		return fmt.Errorf("missing required field %q", "kinds")
	}

	if raw, present := object["name"]; present {
		if err := (contract.Decode[string])(raw, &decoded.Name); err != nil {
			return fmt.Errorf("field %q: %w", "name", err)
		}
	} else {
		return fmt.Errorf("missing required field %q", "name")
	}

	*value = wireReferenceEmbeddingPrefix(decoded)
	return nil
}

// wireReferenceEmbeddingTarget represents the ReferenceEmbeddingTarget contract.
type wireReferenceEmbeddingTarget struct {
	Prefixes []wireReferenceEmbeddingPrefix `json:"prefixes"`
	Raw      string                         `json:"raw"`
	Start    uint32                         `json:"start"`
}

func (value *wireReferenceEmbeddingTarget) UnmarshalJSON(raw []byte) error {
	object, err := contract.Object(raw)
	if err != nil {
		return err
	}

	type wire wireReferenceEmbeddingTarget
	var decoded wire

	if err := contract.Fields(object, "prefixes", "raw", "start"); err != nil {
		return err
	}

	if raw, present := object["prefixes"]; present {
		if err := (func(raw json.RawMessage, value *[]wireReferenceEmbeddingPrefix) error {
			if err := contract.Array(raw, value, contract.Decode[wireReferenceEmbeddingPrefix]); err != nil {
				return err
			}

			if len(*value) < 1 {
				return fmt.Errorf("array shorter than schema bound")
			}

			if len(*value) > 32 {
				return fmt.Errorf("array longer than schema bound")
			}

			return nil
		})(raw, &decoded.Prefixes); err != nil {
			return fmt.Errorf("field %q: %w", "prefixes", err)
		}
	} else {
		return fmt.Errorf("missing required field %q", "prefixes")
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

	*value = wireReferenceEmbeddingTarget(decoded)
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
