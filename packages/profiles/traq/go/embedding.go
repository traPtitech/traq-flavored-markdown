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

// ReferenceEmbeddingTarget groups the lookups for one marker in the source.
type ReferenceEmbeddingTarget struct {
	Start    uint32
	Raw      string
	Prefixes []ReferenceEmbeddingPrefix
}

// ReferenceEmbeddingPrefix describes Count lookups of decreasing byte length for each kind.
type ReferenceEmbeddingPrefix struct {
	End   uint32
	Count uint32
	Name  string
	Kinds []ReferenceKind
}

// ReferenceEmbeddingPlan owns the validated lookups and the source they index.
type ReferenceEmbeddingPlan struct {
	source  markdown.SourceText
	targets []ReferenceEmbeddingTarget
}

func (prefix ReferenceEmbeddingPrefix) valid(raw string) bool {
	count := int(prefix.Count)
	if prefix.Count < 1 || prefix.Count > 32 || len(raw) <= count || len(prefix.Name) < count || !utf8.ValidString(prefix.Name) {
		return false
	}

	for offset := 1; offset < count; offset++ {
		if raw[len(raw)-offset] >= utf8.RuneSelf || prefix.Name[len(prefix.Name)-offset] >= utf8.RuneSelf {
			return false
		}
	}

	for _, kind := range prefix.Kinds {
		switch kind {
		case ReferenceKindUser, ReferenceKindGroup, ReferenceKindChannel:
		default:
			return false
		}
	}

	return len(prefix.Kinds) >= 1 && len(prefix.Kinds) <= 2
}

// BindReferenceEmbedding validates even overlapping alternatives before resolution begins.
func BindReferenceEmbedding(source string, targets []ReferenceEmbeddingTarget) (ReferenceEmbeddingPlan, error) {
	text, err := markdown.NewSourceText(source)
	if err != nil {
		return ReferenceEmbeddingPlan{}, err
	}

	owned := slices.Clone(targets)

	for i, target := range owned {
		if i > 0 && target.Start < owned[i-1].Start {
			return ReferenceEmbeddingPlan{}, fmt.Errorf("reference target %d is out of source order", i)
		}

		if len(target.Prefixes) == 0 {
			return ReferenceEmbeddingPlan{}, fmt.Errorf("reference target %d has no prefixes", i)
		}

		prefixes := slices.Clone(target.Prefixes)
		var previousEnd uint32

		for j, prefix := range prefixes {
			raw, err := text.Slice(markdown.Span{Start: target.Start, End: prefix.End})
			if err != nil || (j == 0 && raw != target.Raw) || (j > 0 && prefix.End >= previousEnd) || !prefix.valid(raw) {
				return ReferenceEmbeddingPlan{}, fmt.Errorf("invalid prefix %d for reference target %d", j, i)
			}

			prefixes[j].Kinds = slices.Clone(prefix.Kinds)
			previousEnd = prefix.End - prefix.Count + 1
		}

		owned[i].Prefixes = prefixes
	}

	return ReferenceEmbeddingPlan{source: text, targets: owned}, nil
}

func (p ReferenceEmbeddingPlan) Source() string { return p.source.String() }

func (target ReferenceEmbeddingTarget) candidates(yield func(ReferenceEmbeddingCandidate) bool) {
	for _, prefix := range target.Prefixes {
		for offset := range prefix.Count {
			end := prefix.End - offset
			raw := target.Raw[:end-target.Start]
			name := prefix.Name[:len(prefix.Name)-int(offset)]

			for _, kind := range prefix.Kinds {
				if !yield(ReferenceEmbeddingCandidate{Start: target.Start, End: end, Raw: raw, Name: name, Kind: kind}) {
					return
				}
			}
		}
	}
}

func (p ReferenceEmbeddingPlan) Candidates() []ReferenceEmbeddingCandidate {
	var candidates []ReferenceEmbeddingCandidate

	for _, target := range p.targets {
		candidates = slices.AppendSeq(candidates, target.candidates)
	}

	return candidates
}

// Apply resolves the ordered candidates in their original source, preserving all other bytes.
func (plan ReferenceEmbeddingPlan) Apply(resolve func(ReferenceKind, string) (string, bool)) (string, error) {
	if len(plan.targets) == 0 {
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
	edits := make([]markdown.SourceEdit, 0, len(plan.targets))

	for _, target := range plan.targets {
		if target.Start < position {
			continue
		}

		for candidate := range target.candidates {
			id, ok := resolve(candidate.Kind, candidate.Name)
			if !ok || id == "" {
				continue
			}

			encoded, err := candidate.encode(id)
			if err != nil {
				return "", err
			}

			edits = append(edits, markdown.SourceEdit{Span: candidate.span(), Text: encoded})
			position = candidate.End
			break
		}
	}

	return plan.source.Replace(edits)
}

func (candidate ReferenceEmbeddingCandidate) encode(id string) (string, error) {
	if !utf8.ValidString(id) {
		return "", &markdown.Error{
			Code:      markdown.ErrorCodeInvalidUTF8,
			Operation: "embedReferences",
			Message:   "resolved identifier is not valid UTF-8",
		}
	}

	if _, valid := referenceID(id); !valid {
		return "", &markdown.Error{
			Code:      markdown.ErrorCodeInvalidRequest,
			Operation: "embedReferences",
			Message:   "reference resolver returned an invalid UUID",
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

	return "!" + javascriptJSON(encoded.Bytes()), nil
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
