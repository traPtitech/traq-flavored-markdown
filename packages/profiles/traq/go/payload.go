package traqprofile

import (
	"github.com/traPtitech/traq-flavored-markdown/packages/core/go/ast"
	commonmark "github.com/traPtitech/traq-flavored-markdown/packages/plugins/commonmark/go"
	extensions "github.com/traPtitech/traq-flavored-markdown/packages/plugins/extensions/go"
	traq "github.com/traPtitech/traq-flavored-markdown/packages/plugins/traq/go"
	"github.com/traPtitech/traq-flavored-markdown/packages/sdk/go"
)

var payloads = markdown.CombinePayloadFactories(commonmark.NewPayload, extensions.NewPayload, traq.NewPayload)

// NewPayload constructs a typed payload for a node kind in the traQ profile.
func NewPayload(kind string) markdown.Payload {
	return payloads(kind)
}

// RuntimeOptions describes the payload types and source-backed text field of the traQ profile.
func RuntimeOptions() markdown.RuntimeOptions {
	return markdown.RuntimeOptions{Payloads: NewPayload, SourceText: ast.SourceTextLayout{Kind: commonmark.TextName, Field: "value"}}
}
