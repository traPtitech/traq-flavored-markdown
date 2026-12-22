// Package tfm parses and processes traQ Flavored Markdown using the bundled runtime.
package tfm

import (
	"context"

	"github.com/traPtitech/traq-flavored-markdown/packages/profiles/traq/go"
	"github.com/traPtitech/traq-flavored-markdown/packages/runtimes/traq/go"
	"github.com/traPtitech/traq-flavored-markdown/packages/sdk/go"
)

type Runtime = traqruntime.Runtime
type Capabilities = traqruntime.Capabilities
type Parser = markdown.Parser
type Output = markdown.Output
type Document = markdown.Document
type Node = markdown.Node
type ParsedSyntax = markdown.ParsedSyntax
type SourceSyntax = markdown.SourceSyntax
type SyntaxMarker = markdown.SyntaxMarker
type Span = markdown.Span
type SourceText = markdown.SourceText
type SourceEdit = markdown.SourceEdit
type Grammar = markdown.Grammar
type Plugin = markdown.Plugin
type Selection = markdown.Selection
type Error = markdown.Error
type ErrorCode = markdown.ErrorCode
type ValidationError = markdown.ValidationError

const (
	ErrorCodeInvalidUTF8      = markdown.ErrorCodeInvalidUTF8
	ErrorCodeInvalidRequest   = markdown.ErrorCodeInvalidRequest
	ErrorCodeInvalidDocument  = markdown.ErrorCodeInvalidDocument
	ErrorCodeInvalidMode      = markdown.ErrorCodeInvalidMode
	ErrorCodeNotConfigured    = markdown.ErrorCodeNotConfigured
	ErrorCodeResourceLimit    = markdown.ErrorCodeResourceLimit
	ErrorCodeInternalError    = markdown.ErrorCodeInternalError
	ErrorCodeDisposed         = markdown.ErrorCodeDisposed
	ErrorCodeTransportError   = markdown.ErrorCodeTransportError
	ErrorCodeContractMismatch = markdown.ErrorCodeContractMismatch
	ErrorCodeCanceled         = markdown.ErrorCodeCanceled
	ErrorCodeDeadlineExceeded = markdown.ErrorCodeDeadlineExceeded
)

type PlainTextRenderer = traqruntime.PlainTextRenderer
type PlainTextRendererOptions = traqruntime.PlainTextRendererOptions
type WhitespacePolicy = traqruntime.WhitespacePolicy
type MessageExtractor = traqruntime.MessageExtractor
type MessageExtractorOptions = traqruntime.MessageExtractorOptions
type MessageExtraction = traqruntime.MessageExtraction
type References = traqruntime.References
type ReferenceKind = traqruntime.ReferenceKind
type ReferenceEmbeddingPlan = traqruntime.ReferenceEmbeddingPlan

const (
	WhitespacePolicyCollapse = traqruntime.WhitespacePolicyCollapse
	WhitespacePolicyPreserve = traqruntime.WhitespacePolicyPreserve
	ReferenceKindUser        = traqruntime.ReferenceKindUser
	ReferenceKindGroup       = traqruntime.ReferenceKindGroup
	ReferenceKindChannel     = traqruntime.ReferenceKindChannel
)

// NewRuntime opens the bundled Wasm artifact and owns all its processors.
func NewRuntime(ctx context.Context) (*Runtime, error) { return traqruntime.NewRuntime(ctx) }

// V1 selects the traQ v1 grammar.
func V1() Grammar { return traqprofile.V1() }

// GrammarOf combines plugins under the default traQ rule order.
func GrammarOf(selections ...Selection) (Grammar, error) {
	return traqprofile.GrammarOf(selections...)
}

func NewSourceText(source string) (SourceText, error) { return markdown.NewSourceText(source) }

// PayloadAs decodes a detached T. An unrelated node returns false and no error.
func PayloadAs[T any](node Node) (T, bool, error) { return markdown.PayloadAs[T](node) }

// AST requests the shared document in a call to Process.
func AST(target **Document) Output { return markdown.AST(target) }

// Project adds a custom host computation to Process.
func Project[T any](target *T, project func(*Document) (T, error)) Output {
	return markdown.Project(target, project)
}

func PlanReferenceEmbedding(target *ReferenceEmbeddingPlan) Output {
	return traqruntime.PlanReferenceEmbedding(target)
}

func UnembedReferences(target *string) Output { return traqruntime.UnembedReferences(target) }

func MentionsUser(references References, userID string, groupIDs []string) bool {
	return traqruntime.MentionsUser(references, userID, groupIDs)
}
