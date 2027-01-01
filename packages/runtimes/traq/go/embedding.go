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

	targets := make([]traqprofile.ReferenceEmbeddingTarget, len(wire.Targets))

	for i, target := range wire.Targets {
		prefixes := make([]traqprofile.ReferenceEmbeddingPrefix, len(target.Prefixes))

		for j, prefix := range target.Prefixes {
			kinds := make([]ReferenceKind, len(prefix.Kinds))

			for k, kind := range prefix.Kinds {
				kinds[k] = ReferenceKind(kind)
			}

			prefixes[j] = traqprofile.ReferenceEmbeddingPrefix{End: prefix.End, Count: prefix.Count, Name: prefix.Name, Kinds: kinds}
		}

		targets[i] = traqprofile.ReferenceEmbeddingTarget{Start: target.Start, Raw: target.Raw, Prefixes: prefixes}
	}

	plan, err := traqprofile.BindReferenceEmbedding(source, targets)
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
