package binding

import (
	"context"
	"errors"

	"github.com/traPtitech/traq-flavored-markdown/packages/core/go/ast"
)

// ErrorCode classifies a Markdown failure.
type ErrorCode string

// ParsePhase identifies the parser stage that raised an error.
type ParsePhase string

const (
	ErrorCodeDisposed         ErrorCode = "disposed"
	ErrorCodeTransportError   ErrorCode = "transport_error"
	ErrorCodeContractMismatch ErrorCode = "contract_mismatch"
	ErrorCodeCanceled         ErrorCode = "canceled"
	ErrorCodeDeadlineExceeded ErrorCode = "deadline_exceeded"
)

// Error retains stable wire diagnostics and host-side operation/cause context.
type Error struct {
	Code        ErrorCode  `json:"code"`
	Message     string     `json:"message"`
	Resource    string     `json:"resource,omitempty"`
	Path        string     `json:"path,omitempty"`
	Offset      *uint32    `json:"offset,omitempty"`
	Span        *ast.Span  `json:"span,omitempty"`
	Phase       ParsePhase `json:"phase,omitempty"`
	Rule        string     `json:"rule,omitempty"`
	PayloadType string     `json:"payloadType,omitempty"`
	Operation   string     `json:"-"`
	Cause       error      `json:"-"`
}

func (e *Error) Error() string                      { return string(e.Code) + ": " + e.Message }
func (e *Error) Unwrap() error                      { return e.Cause }
func failure(code ErrorCode, message string) *Error { return &Error{Code: code, Message: message} }

func causedFailure(code ErrorCode, cause error) *Error {
	return &Error{Code: code, Message: cause.Error(), Cause: cause}
}

// WithOperation preserves errors.Is/errors.As while adding operation context.
func WithOperation(err error, operation string) error {
	if err == nil {
		return nil
	}

	var typed *Error

	if errors.As(err, &typed) {
		if typed.Operation == operation {
			return err
		}

		contextual := *typed
		contextual.Operation = operation
		contextual.Cause = err

		return &contextual
	}

	code := ErrorCodeTransportError

	switch {
	case errors.Is(err, context.Canceled):
		code = ErrorCodeCanceled
	case errors.Is(err, context.DeadlineExceeded):
		code = ErrorCodeDeadlineExceeded
	}

	return &Error{Code: code, Message: err.Error(), Operation: operation, Cause: err}
}

func resource(name string) *Error {
	return &Error{Code: "resource_limit", Message: name + " limit exceeded", Resource: name}
}

// DocumentError preserves structured validation diagnostics and their original cause.
func DocumentError(err error) error {
	if err == nil {
		return nil
	}

	var validation *ast.ValidationError

	if errors.As(err, &validation) {
		code := ErrorCode("invalid_document")
		switch {
		case validation.Resource != "":
			code = "resource_limit"
		case errors.Is(validation, ast.ErrInvalidUTF8):
			code = "invalid_utf8"
		}

		return &Error{Code: code, Message: validation.Message, Path: validation.Path, Resource: validation.Resource, Span: validation.Span, Cause: err}
	}

	return causedFailure("invalid_document", err)
}
