package ast

import (
	"fmt"
	"math"
	"strings"
	"unicode/utf8"
)

// SourceText owns exact UTF-8 source bytes and checks all byte-oriented edits.
type SourceText struct{ text string }

type SourceEdit struct {
	Span Span
	Text string
}

func NewSourceText(source string) (SourceText, error) {
	if uint64(len(source)) > math.MaxUint32 {
		return SourceText{}, invalid("$.source", "source exceeds the span offset range")
	}

	if err := validateSourceEncoding(source); err != nil {
		return SourceText{}, err
	}

	return SourceText{text: source}, nil
}

func (s SourceText) String() string { return s.text }

const invalidSpanMessage = "span is outside source or splits UTF-8"

func (s SourceText) contains(span Span) bool {
	return span.Start <= span.End && IsBoundary(s.text, span.Start) && IsBoundary(s.text, span.End)
}

func (s SourceText) Slice(span Span) (string, error) {
	if !s.contains(span) {
		return "", &ValidationError{Path: "$.span", Span: &span, Message: invalidSpanMessage}
	}

	return s.text[span.Start:span.End], nil
}

func (edit SourceEdit) failure(index int, field, message string, cause error) error {
	return &ValidationError{
		Path:    fmt.Sprintf("$.edits[%d].%s", index, field),
		Span:    new(edit.Span),
		Message: message,
		cause:   cause,
	}
}

func (s SourceText) Replace(edits []SourceEdit) (string, error) {
	if len(edits) == 0 {
		return s.text, nil
	}

	var output strings.Builder
	position := uint32(0)

	for index, edit := range edits {
		if !s.contains(edit.Span) {
			return "", edit.failure(index, "span", invalidSpanMessage, nil)
		}

		if edit.Span.Start < position {
			return "", edit.failure(index, "span", "source edits must be ordered and disjoint", nil)
		}

		if !utf8.ValidString(edit.Text) {
			return "", edit.failure(index, "text", "replacement is not valid UTF-8", ErrInvalidUTF8)
		}

		output.WriteString(s.text[position:edit.Span.Start])
		output.WriteString(edit.Text)
		position = edit.Span.End
	}

	output.WriteString(s.text[position:])
	return output.String(), nil
}

// ValidateSource checks the document byte limit and UTF-8 encoding.
func ValidateSource(source string) error {
	if len(source) > maxSourceBytes {
		return limit("$.source", "source_bytes", maxSourceBytes, uint64(len(source)))
	}

	return validateSourceEncoding(source)
}

func validateSourceEncoding(source string) error {
	if !utf8.ValidString(source) {
		return invalidUTF8("$.source", "invalid UTF-8")
	}

	return nil
}

// IsBoundary reports whether a byte offset lies on a rune boundary in valid UTF-8 source.
func IsBoundary(source string, position uint32) bool {
	return uint64(position) <= uint64(len(source)) && (int(position) == len(source) || utf8.RuneStart(source[position]))
}
