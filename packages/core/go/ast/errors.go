package ast

import (
	"errors"
	"math"
)

// ErrInvalidUTF8 identifies source, replacement text, or payloads with invalid UTF-8.
var ErrInvalidUTF8 = errors.New("invalid UTF-8")

// ValidationError identifies an invalid document without requiring message parsing.
type ValidationError struct {
	Path     string
	NodePath []uint32
	Resource string
	Limit    *uint32
	Actual   *uint32
	Message  string
	Span     *Span
	cause    error
}

func (e *ValidationError) Error() string { return e.Path + ": " + e.Message }
func (e *ValidationError) Unwrap() error { return e.cause }
func invalid(path, message string) error { return &ValidationError{Path: path, Message: message} }

func invalidUTF8(path, message string) error {
	return &ValidationError{Path: path, Message: message, cause: ErrInvalidUTF8}
}

func limit(path, resource string, maximum int, actual uint64) error {
	detail := &ValidationError{Path: path, Resource: resource, Limit: new(uint32(maximum)), Message: resource + " limit exceeded"}
	if actual <= math.MaxUint32 {
		detail.Actual = new(uint32(actual))
	}

	return detail
}

// Reconstruct the sibling indices only on failure. Preorder IDs alone cannot
// distinguish a descendant from a later sibling.
func atNode(err error, id int, subtreeEnd func(int) int) error {
	var detail *ValidationError
	if !errors.As(err, &detail) {
		return err
	}

	var path []uint32
	var sibling uint32

	for i := 0; i < id; {
		end := subtreeEnd(i)
		if end > id {
			path = append(path, sibling)
			sibling = 0
			i++
		} else {
			sibling++
			i = end
		}
	}

	detail.NodePath = append(path, sibling)
	return err
}
