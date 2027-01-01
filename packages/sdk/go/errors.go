package markdown

import (
	binding "github.com/traPtitech/traq-flavored-markdown/packages/sdk/go/internal/wasm"
)

// Error carries stable failure codes and optional source/document diagnostics.
type Error = binding.Error

// ErrorCode identifies a native or host-side Markdown failure.
type ErrorCode = binding.ErrorCode

// ParsePhase identifies the parser stage that raised an error.
type ParsePhase = binding.ParsePhase

const (
	ErrorCodeDisposed         = binding.ErrorCodeDisposed
	ErrorCodeTransportError   = binding.ErrorCodeTransportError
	ErrorCodeContractMismatch = binding.ErrorCodeContractMismatch
	ErrorCodeCanceled         = binding.ErrorCodeCanceled
	ErrorCodeDeadlineExceeded = binding.ErrorCodeDeadlineExceeded
)
