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
type GrammarCatalog = markdown.GrammarCatalog
type DocumentLimits = markdown.DocumentLimits
type CompiledGrammar = markdown.CompiledGrammar
type Parser[T any] = markdown.Parser[T]
type Processor[T any] = markdown.Processor[T]
type Output[T any] = markdown.Output[T]
type OutputSource[T any] = markdown.OutputSource[T]
type ASTOutput = markdown.ASTOutput
type Document = markdown.Document
type Node = markdown.Node
type SyntaxDocument = markdown.SyntaxDocument
type SourceSyntax = markdown.SourceSyntax
type SyntaxMarker = markdown.SyntaxMarker
type Span = markdown.Span
type SourceText = markdown.SourceText
type SourceEdit = markdown.SourceEdit
type Grammar = markdown.Grammar
type GrammarConfiguration = markdown.GrammarConfiguration
type PluginSelection = markdown.PluginSelection
type PluginExport = markdown.PluginExport
type GrammarOption = markdown.GrammarOption
type Plugin = markdown.Plugin
type Selection = markdown.Selection
type Error = markdown.Error
type ErrorCode = markdown.ErrorCode
type ParsePhase = markdown.ParsePhase
type ValidationError = markdown.ValidationError

const (
	ParsePhaseBlock  = markdown.ParsePhaseBlock
	ParsePhaseInline = markdown.ParsePhaseInline
	ParsePhaseText   = markdown.ParsePhaseText
)

const (
	ErrorCodeInvalidUTF8       = markdown.ErrorCodeInvalidUTF8
	ErrorCodeInvalidRequest    = markdown.ErrorCodeInvalidRequest
	ErrorCodeInvalidGrammar    = markdown.ErrorCodeInvalidGrammar
	ErrorCodeInvalidRuleOutput = markdown.ErrorCodeInvalidRuleOutput
	ErrorCodeInvalidDocument   = markdown.ErrorCodeInvalidDocument
	ErrorCodeMissingSyntax     = markdown.ErrorCodeMissingSyntax
	ErrorCodeInvalidEdit       = markdown.ErrorCodeInvalidEdit
	ErrorCodeInvalidMode       = markdown.ErrorCodeInvalidMode
	ErrorCodeNotConfigured     = markdown.ErrorCodeNotConfigured
	ErrorCodeResourceLimit     = markdown.ErrorCodeResourceLimit
	ErrorCodeInternalError     = markdown.ErrorCodeInternalError
	ErrorCodeDisposed          = markdown.ErrorCodeDisposed
	ErrorCodeTransportError    = markdown.ErrorCodeTransportError
	ErrorCodeContractMismatch  = markdown.ErrorCodeContractMismatch
	ErrorCodeCanceled          = markdown.ErrorCodeCanceled
	ErrorCodeDeadlineExceeded  = markdown.ErrorCodeDeadlineExceeded
)

type PlainTextRendererOptions = traqruntime.PlainTextRendererOptions
type WhitespacePolicy = traqruntime.WhitespacePolicy
type SpoilerPolicy = traqruntime.SpoilerPolicy
type MessageExtractorOptions = traqruntime.MessageExtractorOptions
type MessageExtraction = traqruntime.MessageExtraction
type References = traqruntime.References
type EmbeddedInfo = traqruntime.EmbeddedInfo
type EmbeddedKind = traqruntime.EmbeddedKind
type ReferenceKind = traqruntime.ReferenceKind
type ReferenceEmbeddingPlan = traqruntime.ReferenceEmbeddingPlan
type ReferenceEmbeddingCandidate = traqruntime.ReferenceEmbeddingCandidate

const (
	WhitespacePolicyCollapse = traqruntime.WhitespacePolicyCollapse
	WhitespacePolicyPreserve = traqruntime.WhitespacePolicyPreserve
	SpoilerPolicyMask        = traqruntime.SpoilerPolicyMask
	SpoilerPolicyReveal      = traqruntime.SpoilerPolicyReveal
	EmbeddedKindUser         = traqruntime.EmbeddedKindUser
	EmbeddedKindGroup        = traqruntime.EmbeddedKindGroup
	EmbeddedKindChannel      = traqruntime.EmbeddedKindChannel
	EmbeddedKindFile         = traqruntime.EmbeddedKindFile
	EmbeddedKindMessage      = traqruntime.EmbeddedKindMessage
	ReferenceKindUser        = traqruntime.ReferenceKindUser
	ReferenceKindGroup       = traqruntime.ReferenceKindGroup
	ReferenceKindChannel     = traqruntime.ReferenceKindChannel
)

// NewRuntime opens the bundled Wasm artifact and owns all its processors.
func NewRuntime(ctx context.Context) (*Runtime, error) { return traqruntime.NewRuntime(ctx) }

// Minimal selects the text and paragraph rules.
func Minimal() Grammar { return traqprofile.Minimal() }

// CommonMark selects the full CommonMark grammar, including HTML.
func CommonMark() Grammar { return traqprofile.CommonMark() }

// V1 selects the traQ v1 grammar.
func V1() Grammar { return traqprofile.V1() }

// GrammarOf combines plugins under the default traQ rule order.
func GrammarOf(selections ...Selection) (Grammar, error) {
	return traqprofile.GrammarOf(selections...)
}

// WithOrder changes rule precedence while preserving the selected plugins.
func WithOrder(order string) GrammarOption { return markdown.WithOrder(order) }

// WithPlugin preserves the current variant unless the selection specifies one.
func WithPlugin(selection Selection) GrammarOption { return markdown.WithPlugin(selection) }

// WithoutPlugin removes both the plugin and its variant.
func WithoutPlugin(plugin Plugin) GrammarOption { return markdown.WithoutPlugin(plugin) }

func NewSourceText(source string) (SourceText, error) { return markdown.NewSourceText(source) }

// PayloadAs decodes a detached T. An unrelated node returns false and no error.
func PayloadAs[T any](node Node) (T, bool, error) { return markdown.PayloadAs[T](node) }

// AST selects the parsed document.
func AST() ASTOutput { return markdown.AST() }

// Combine evaluates both inputs on the same document.
func Combine[A, B, R any](a OutputSource[A], b OutputSource[B], combine func(A, B) (R, error)) Output[R] {
	return markdown.Combine(a, b, combine)
}

// PlainText selects plain text for a parser or processor.
func PlainText(options PlainTextRendererOptions) Output[string] {
	return traqruntime.PlainText(options)
}

// ExtractMessage selects message text, references, attachments, and citations.
func ExtractMessage(options MessageExtractorOptions) Output[MessageExtraction] {
	return traqruntime.ExtractMessage(options)
}

// PlanReferenceEmbedding collects ordered name lookups for unresolved references.
func PlanReferenceEmbedding() Output[ReferenceEmbeddingPlan] {
	return traqruntime.PlanReferenceEmbedding()
}

// UnembedReferences restores embedded references to their original labels.
func UnembedReferences() Output[string] { return traqruntime.UnembedReferences() }

// MentionsUser matches direct mentions and memberships in mentioned groups.
func MentionsUser(references References, userID string, groupIDs []string) bool {
	return traqruntime.MentionsUser(references, userID, groupIDs)
}
