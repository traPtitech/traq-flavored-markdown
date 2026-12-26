package traqprofile

import (
	"bytes"
	"encoding/json"
	"fmt"
	"slices"
	"strings"
	"unicode/utf8"

	traq "github.com/traPtitech/traq-flavored-markdown/packages/plugins/traq/go"
	"github.com/traPtitech/traq-flavored-markdown/packages/sdk/go"
)

type ReferenceKind = traq.ReferenceKind

const (
	ReferenceKindUser    = traq.ReferenceKindUser
	ReferenceKindGroup   = traq.ReferenceKindGroup
	ReferenceKindChannel = traq.ReferenceKindChannel
)

// ReferenceEmbeddingCandidate is one possible lookup for a span of Markdown.
type ReferenceEmbeddingCandidate struct {
	End   uint32        `json:"end"`
	Kind  ReferenceKind `json:"kind"`
	Name  string        `json:"name"`
	Raw   string        `json:"raw"`
	Start uint32        `json:"start"`
}

func (c ReferenceEmbeddingCandidate) span() markdown.Span {
	return markdown.Span{Start: c.Start, End: c.End}
}

// ReferenceEmbeddingPlan owns the validated lookups and the source they index.
type ReferenceEmbeddingPlan struct {
	source     markdown.SourceText
	candidates []ReferenceEmbeddingCandidate
}

// BindReferenceEmbedding validates even overlapping alternatives before resolution begins.
func BindReferenceEmbedding(source string, candidates []ReferenceEmbeddingCandidate) (ReferenceEmbeddingPlan, error) {
	text, err := markdown.NewSourceText(source)
	if err != nil {
		return ReferenceEmbeddingPlan{}, err
	}

	owned := slices.Clone(candidates)

	for i, candidate := range owned {
		if i > 0 && candidate.Start < owned[i-1].Start {
			return ReferenceEmbeddingPlan{}, fmt.Errorf("reference candidate %d is out of source order", i)
		}

		raw, err := text.Slice(candidate.span())
		if err != nil || raw == "" || raw != candidate.Raw {
			return ReferenceEmbeddingPlan{}, fmt.Errorf("reference candidate %d does not match its source", i)
		}

		owned[i].Raw = raw

		if !utf8.ValidString(candidate.Name) {
			return ReferenceEmbeddingPlan{}, fmt.Errorf("reference candidate %d has an invalid UTF-8 name", i)
		}

		switch candidate.Kind {
		case ReferenceKindUser, ReferenceKindGroup, ReferenceKindChannel:
		default:
			return ReferenceEmbeddingPlan{}, fmt.Errorf("reference candidate %d has an invalid lookup kind", i)
		}
	}

	return ReferenceEmbeddingPlan{source: text, candidates: owned}, nil
}

func (p ReferenceEmbeddingPlan) Source() string { return p.source.String() }

func (p ReferenceEmbeddingPlan) Candidates() []ReferenceEmbeddingCandidate {
	return slices.Clone(p.candidates)
}

// Apply resolves the ordered candidates in their original source, preserving all other bytes.
func (plan ReferenceEmbeddingPlan) Apply(resolve func(ReferenceKind, string) (string, bool)) (string, error) {
	if len(plan.candidates) == 0 {
		return plan.Source(), nil
	}

	if resolve == nil {
		return "", &markdown.Error{
			Code:      markdown.ErrorCodeInvalidRequest,
			Operation: "embedReferences",
			Message:   "embedding resolver is required",
		}
	}

	position := uint32(0)
	edits := make([]markdown.SourceEdit, 0, len(plan.candidates))

	for _, candidate := range plan.candidates {
		if candidate.Start < position {
			continue
		}

		id, ok := resolve(candidate.Kind, candidate.Name)
		if !ok || id == "" {
			continue
		}

		if !utf8.ValidString(id) {
			return "", &markdown.Error{
				Code:      markdown.ErrorCodeInvalidUTF8,
				Operation: "embedReferences",
				Message:   "resolved identifier is not valid UTF-8",
			}
		}

		value := struct {
			Type string `json:"type"`
			Raw  string `json:"raw"`
			ID   string `json:"id"`
		}{Type: string(candidate.Kind), Raw: candidate.Raw, ID: id}

		var encoded bytes.Buffer
		encoder := json.NewEncoder(&encoded)
		encoder.SetEscapeHTML(false)
		if err := encoder.Encode(value); err != nil {
			return "", err
		}

		edits = append(edits, markdown.SourceEdit{
			Span: candidate.span(),
			Text: "!" + javascriptJSON(encoded.Bytes()),
		})
		position = candidate.End
	}

	return plan.source.Replace(edits)
}

// MentionsUser matches direct user mentions and memberships in mentioned groups.
func MentionsUser(mentions, groupMentions []string, userID string, groupIDs []string) bool {
	return slices.Contains(mentions, userID) || slices.ContainsFunc(groupMentions, func(id string) bool {
		return slices.Contains(groupIDs, id)
	})
}

// Go escapes JavaScript line separators even with HTML escaping disabled.
func javascriptJSON(raw []byte) string {
	raw = bytes.TrimSuffix(raw, []byte{'\n'})

	if !bytes.Contains(raw, []byte("\\u2028")) && !bytes.Contains(raw, []byte("\\u2029")) {
		return string(raw)
	}

	var output strings.Builder

	for len(raw) > 0 {
		if raw[0] != '\\' || len(raw) == 1 {
			output.WriteByte(raw[0])
			raw = raw[1:]
			continue
		}

		switch {
		case bytes.HasPrefix(raw, []byte("\\u2028")):
			output.WriteRune('\u2028')
			raw = raw[6:]
		case bytes.HasPrefix(raw, []byte("\\u2029")):
			output.WriteRune('\u2029')
			raw = raw[6:]
		default:
			output.Write(raw[:2])
			raw = raw[2:]
		}
	}

	return output.String()
}
