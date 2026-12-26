package traqruntime

import (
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

	candidates := make([]ReferenceEmbeddingCandidate, len(wire.Candidates))

	for i, candidate := range wire.Candidates {
		candidates[i] = ReferenceEmbeddingCandidate{
			Start: candidate.Start,
			End:   candidate.End,
			Kind:  ReferenceKind(candidate.Kind),
			Name:  candidate.Name,
			Raw:   candidate.Raw,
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
