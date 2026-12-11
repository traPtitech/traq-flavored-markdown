package ast

import "errors"

// ErrInvalidUTF8 identifies source, replacement text, or payloads with invalid UTF-8.
var ErrInvalidUTF8 = errors.New("invalid UTF-8")

// ValidationError identifies an invalid document without requiring message parsing.
type ValidationError struct {
	Path     string
	Resource string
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

func limit(path, resource string) error {
	return &ValidationError{Path: path, Resource: resource, Message: resource + " limit exceeded"}
}
