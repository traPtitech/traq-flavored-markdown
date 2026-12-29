package traqruntime

import (
	"encoding/json"
	"errors"
	"unicode/utf8"

	"github.com/traPtitech/traq-flavored-markdown/packages/sdk/go"
	"github.com/traPtitech/traq-flavored-markdown/packages/sdk/go/spi"
)

// PlainText selects plain text with the given rendering options.
func PlainText(options PlainTextRendererOptions) markdown.Output[string] {
	// The request can be prepared long after the caller reuses its options.
	options.LineBreaks = cloneOption(options.LineBreaks)
	options.AttachmentLabel = cloneOption(options.AttachmentLabel)
	options.CitationLabel = cloneOption(options.CitationLabel)

	job := wireDocumentProjection{PlainText: &wireDocumentProjectionPlainText{Options: options}}
	return project(job, decodeText)
}

func cloneOption[T ~string](value *T) *T {
	if value == nil {
		return nil
	}

	return new(*value)
}

// ExtractMessage selects message text, references, attachments, and citations.
func ExtractMessage(options MessageExtractorOptions) markdown.Output[MessageExtraction] {
	job := wireDocumentProjection{Extract: &wireDocumentProjectionExtract{Options: options}}
	return project(job, decodeJSON[MessageExtraction])
}

func decodeText(raw []byte) (string, error) {
	value, err := decodeJSON[*string](raw)
	if err != nil {
		return "", err
	}

	if value == nil {
		return "", errors.New("expected plain text")
	}

	return *value, nil
}

func validateOrigin(origin string) error {
	if len(origin) > inputBytes {
		return spi.ResourceLimit("input_bytes", inputBytes, len(origin))
	}

	if !utf8.ValidString(origin) {
		return &markdown.Error{Code: markdown.ErrorCodeInvalidUTF8, Message: "origin is not valid UTF-8"}
	}

	if len(origin) > maxOriginBytes {
		return spi.ResourceLimit("origin_bytes", maxOriginBytes, len(origin))
	}

	return nil
}

func decodeJSON[T any](raw []byte) (result T, err error) {
	err = json.Unmarshal(raw, &result)
	return
}

var outputOperations = spi.OutputOperations{
	Parser:    spi.ParserOperations{Prepare: operationPrepareParser, Parse: operationParsePrepared, Drop: operationDropParser},
	Processor: spi.ProcessorOperations{Configure: operationConfigureProcessor, Process: operationProcess},
}

// Validate before encoding/json can replace invalid UTF-8 with U+FFFD.
func (job wireDocumentProjection) request() (any, error) {
	switch {
	case job.PlainText != nil:
		options := job.PlainText.Options

		for _, label := range []*string{options.AttachmentLabel, options.CitationLabel} {
			if label != nil && !utf8.ValidString(*label) {
				return nil, &markdown.Error{Code: markdown.ErrorCodeInvalidUTF8, Message: "plain text label is not valid UTF-8"}
			}
		}

		return job, validateOrigin(options.Origin)
	case job.Extract != nil:
		return job, validateOrigin(job.Extract.Options.Origin)
	default:
		return job, nil
	}
}

func project[T any](job wireDocumentProjection, decode func([]byte) (T, error)) markdown.Output[T] {
	return markdown.NativeOutput(processingContract, outputOperations, job.request, func(_ string, raw []byte) (T, error) { return decode(raw) })
}
