package traqruntime

import (
	"fmt"

	"github.com/traPtitech/traq-flavored-markdown/packages/profiles/traq/go"
	"github.com/traPtitech/traq-flavored-markdown/packages/sdk/go"
)

type ReferenceEmbeddingPlan = traqprofile.ReferenceEmbeddingPlan
type ReferenceEmbeddingCandidate = traqprofile.ReferenceEmbeddingCandidate
type ReferenceKind = traqprofile.ReferenceKind

const (
	ReferenceKindUser    = traqprofile.ReferenceKindUser
	ReferenceKindGroup   = traqprofile.ReferenceKindGroup
	ReferenceKindChannel = traqprofile.ReferenceKindChannel
)

// PlanReferenceEmbedding requests the ordered name lookups for reference embedding.
func PlanReferenceEmbedding() markdown.Output[ReferenceEmbeddingPlan] {
	job := wireDocumentProjection{PlanReferenceEmbedding: &wireDocumentProjectionPlanReferenceEmbedding{}}
	return markdown.NativeOutput(processingContract, outputOperations, job.request, decodeEmbeddingPlan)
}

func decodeEmbeddingPlan(source string, raw []byte) (ReferenceEmbeddingPlan, error) {
	wire, err := decodeJSON[wireReferenceEmbeddingPlan](raw)
	if err != nil {
		return ReferenceEmbeddingPlan{}, invalidEmbeddingPlan(err)
	}

	var candidates []ReferenceEmbeddingCandidate

	for _, target := range wire.Targets {
		if len(target.Prefixes) == 0 {
			return ReferenceEmbeddingPlan{}, invalidEmbeddingPlan(fmt.Errorf("missing reference prefixes"))
		}

		previousEnd := uint32(0)

		for index, prefix := range target.Prefixes {
			if prefix.End <= target.Start || len(prefix.Kinds) == 0 || (index > 0 && prefix.End >= previousEnd) {
				return ReferenceEmbeddingPlan{}, invalidEmbeddingPlan(fmt.Errorf("invalid reference prefix"))
			}

			length := prefix.End - target.Start
			if index == 0 && uint64(length) != uint64(len(target.Raw)) {
				return ReferenceEmbeddingPlan{}, invalidEmbeddingPlan(fmt.Errorf("invalid reference length"))
			}

			for _, kind := range prefix.Kinds {
				candidates = append(candidates, ReferenceEmbeddingCandidate{
					Start: target.Start, End: prefix.End, Kind: ReferenceKind(kind),
					Name: prefix.Name, Raw: target.Raw[:length],
				})
			}

			previousEnd = prefix.End
		}
	}

	plan, err := traqprofile.BindReferenceEmbedding(source, candidates)
	if err != nil {
		return ReferenceEmbeddingPlan{}, invalidEmbeddingPlan(err)
	}

	return plan, nil
}

func invalidEmbeddingPlan(cause error) *markdown.Error {
	return &markdown.Error{
		Code:    markdown.ErrorCodeTransportError,
		Message: "invalid reference embedding plan",
		Cause:   cause,
	}
}

// UnembedReferences restores the original reference labels.
func UnembedReferences() markdown.Output[string] {
	job := wireDocumentProjection{UnembedReferences: &wireDocumentProjectionUnembedReferences{}}
	return project(job, decodeText)
}

// MentionsUser reports whether the extraction mentions a user or one of their groups.
func MentionsUser(references References, userID string, groupIDs []string) bool {
	return traqprofile.MentionsUser(references.Mentions, references.GroupMentions, userID, groupIDs)
}
